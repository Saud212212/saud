"use client";

import { useActionState, useState } from "react";
import { createInvoiceAction, type FormState } from "../../actions";
import { Card, Field } from "../../components";

/** Client-side preview uses the same 15% line rounding as the server. / المعاينة بنفس قواعد التقريب. */
function preview(lines: { quantity: string; unitPrice: string }[]) {
  let net = 0;
  let vat = 0;
  for (const l of lines) {
    const n = Math.round(Number(l.quantity || 0) * Math.round(Number(l.unitPrice || 0) * 100));
    net += n;
    vat += Math.round((n * 1500) / 10_000);
  }
  return { net: net / 100, vat: vat / 100, total: (net + vat) / 100 };
}

export function InvoiceForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createInvoiceAction, {});
  const [profile, setProfile] = useState<"simplified" | "standard">("simplified");
  const [lines, setLines] = useState([{ name: "", quantity: "1", unitPrice: "" }]);
  const totals = preview(lines);
  const update = (i: number, k: "name" | "quantity" | "unitPrice", v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  return (
    <form action={action} className="space-y-5">
      <Card title="نوع الفاتورة">
        <div className="flex gap-3">
          {(["simplified", "standard"] as const).map((p) => (
            <label key={p} className={`flex-1 cursor-pointer rounded-lg border p-3 ${profile === p ? "border-brand-600 bg-brand-50" : "border-slate-300"}`}>
              <input type="radio" name="profile" value={p} checked={profile === p} onChange={() => setProfile(p)} className="me-2" />
              <span className="font-medium">{p === "simplified" ? "مبسطة (للأفراد B2C)" : "ضريبية (للمنشآت B2B)"}</span>
              <p className="mt-1 text-xs text-slate-500">{p === "simplified" ? "تُبلَّغ للهيئة خلال 24 ساعة" : "تُعتمد من الهيئة قبل إرسالها للعميل"}</p>
            </label>
          ))}
        </div>
      </Card>

      <Card title={profile === "standard" ? "بيانات المشتري (إلزامية)" : "بيانات المشتري (اختيارية)"}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="اسم المشتري" name="buyerName" required={profile === "standard"} />
          <Field label="الرقم الضريبي للمشتري" name="buyerVat" required={false} pattern="3[0-9]{13}3" dir="ltr" />
          {profile === "standard" && (<>
            <Field label="الشارع" name="buyerStreet" /><Field label="رقم المبنى" name="buyerBuilding" pattern="[0-9]{4}" dir="ltr" />
            <Field label="الحي" name="buyerDistrict" /><Field label="المدينة" name="buyerCity" />
            <Field label="الرمز البريدي" name="buyerPostal" pattern="[0-9]{5}" dir="ltr" />
          </>)}
        </div>
      </Card>

      <Card title="البنود (ضريبة 15٪)">
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 gap-2">
              <input name="name" value={l.name} onChange={(e) => update(i, "name", e.target.value)} placeholder="الوصف" required className="col-span-6 rounded-lg border border-slate-300 px-3 py-2" />
              <input name="quantity" value={l.quantity} onChange={(e) => update(i, "quantity", e.target.value)} inputMode="decimal" dir="ltr" className="col-span-2 rounded-lg border border-slate-300 px-3 py-2" aria-label="الكمية" />
              <input name="unitPrice" value={l.unitPrice} onChange={(e) => update(i, "unitPrice", e.target.value)} placeholder="السعر" inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" required dir="ltr" className="col-span-3 rounded-lg border border-slate-300 px-3 py-2" />
              <button type="button" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls))} className="col-span-1 rounded-lg text-slate-400 hover:text-rose-600" aria-label="حذف البند">✕</button>
            </div>
          ))}
          <button type="button" onClick={() => setLines((ls) => [...ls, { name: "", quantity: "1", unitPrice: "" }])} className="text-sm font-medium text-brand-700 hover:underline">+ إضافة بند</button>
        </div>
        <dl className="mt-5 space-y-1 border-t border-slate-200 pt-4 text-sm">
          <div className="flex justify-between"><dt>الإجمالي بدون ضريبة</dt><dd className="num">{totals.net.toFixed(2)} ر.س</dd></div>
          <div className="flex justify-between"><dt>ضريبة القيمة المضافة</dt><dd className="num">{totals.vat.toFixed(2)} ر.س</dd></div>
          <div className="flex justify-between text-base font-bold"><dt>الإجمالي</dt><dd className="num">{totals.total.toFixed(2)} ر.س</dd></div>
        </dl>
      </Card>

      {state.error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-900 disabled:opacity-60">
        {pending ? "جارٍ التوقيع والإرسال…" : "إصدار وتوقيع وإرسال إلى الهيئة"}
      </button>
    </form>
  );
}
