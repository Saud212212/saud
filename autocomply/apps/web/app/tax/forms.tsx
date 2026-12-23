"use client";

import { useActionState } from "react";
import { ERROR_AR } from "@/lib/messages";
import { addPurchaseAction, captureInvoiceAction, zakatAction, type CaptureState, type ZakatState } from "../module-actions";

const money = (h: number | null) => (h === null ? "" : (h / 100).toFixed(2));
const fmt = (h: number) => new Intl.NumberFormat("ar-SA-u-nu-latn", { style: "currency", currency: "SAR" }).format(h / 100);

/**
 * Read a supplier invoice (ZATCA QR or image), then confirm the extracted fields before saving.
 * قراءة فاتورة المورد ثم تأكيد الحقول قبل الحفظ.
 */
export function CaptureForm() {
  const [state, action, pending] = useActionState<CaptureState, FormData>(captureInvoiceAction, {});
  const f = state.fields;
  return (
    <div>
      <form action={action} className="space-y-3">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">محتوى رمز QR (Base64)</span>
          <textarea name="qr" rows={2} dir="ltr" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" placeholder="AQ…" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">أو صورة الفاتورة (PNG / JPEG)</span>
          <input name="image" type="file" accept="image/png,image/jpeg,image/tiff" className="text-sm" />
        </label>
        <button disabled={pending} className="rounded-lg border border-brand-600 px-4 py-2 text-brand-700 hover:bg-brand-50 disabled:opacity-60">{pending ? "جارٍ القراءة…" : "اقرأ الفاتورة"}</button>
      </form>
      {state.error && <p role="alert" className="mt-3 text-sm text-rose-700">{ERROR_AR[state.error] ?? "تعذّرت القراءة"}</p>}
      {f && (
        <form action={addPurchaseAction} className="mt-4 grid gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
          <p className="sm:col-span-2 text-xs text-slate-500">تم استخراج {Math.round(f.confidence * 100)}٪ من الحقول الأساسية — راجعها قبل الحفظ.</p>
          <input type="hidden" name="source" value={f.source === "QR" ? "QR" : "OCR"} />
          <label>المورد<input name="supplierName" required defaultValue={f.supplierName ?? ""} className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
          <label>الرقم الضريبي<input name="supplierVatNumber" defaultValue={f.supplierVatNumber ?? ""} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
          <label>رقم الفاتورة<input name="invoiceNumber" defaultValue={f.invoiceNumber ?? ""} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
          <label>التاريخ<input name="issueDate" type="date" required defaultValue={f.issueDate ?? ""} className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
          <label>الصافي<input name="netAmount" required defaultValue={money(f.netAmount)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
          <label>الضريبة<input name="vatAmount" defaultValue={money(f.vatAmount)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
          <div className="sm:col-span-2"><button className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900">حفظ كمشتريات</button></div>
        </form>
      )}
    </div>
  );
}

const ZAKAT_FIELDS = [
  ["paidUpCapital", "رأس المال المدفوع"], ["retainedEarnings", "الأرباح المبقاة"], ["statutoryReserves", "الاحتياطي النظامي"],
  ["provisionsBeginningOfYear", "المخصصات أول المدة"], ["longTermLiabilities", "القروض والالتزامات طويلة الأجل"], ["adjustedNetProfit", "صافي الربح المعدّل"],
  ["netFixedAssets", "صافي الأصول الثابتة (حسم)"], ["longTermInvestments", "الاستثمارات طويلة الأجل (حسم)"], ["accumulatedLosses", "الخسائر المتراكمة (حسم)"],
] as const;

export function ZakatForm() {
  const [state, action, pending] = useActionState<ZakatState, FormData>(zakatAction, {});
  return (
    <form action={action}>
      <div className="grid gap-2 sm:grid-cols-2">
        {ZAKAT_FIELDS.map(([k, l]) => (
          <label key={k} className="text-sm">{l}<input name={k} type="number" step="0.01" defaultValue="0" dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1" /></label>
        ))}
      </div>
      <button disabled={pending} className="mt-3 rounded-lg border border-brand-600 px-4 py-2 text-brand-700 hover:bg-brand-50 disabled:opacity-60">احسب التقدير</button>
      {state.error && <p role="alert" className="mt-3 text-sm text-rose-700">{ERROR_AR[state.error] ?? "تعذّر الحساب"}</p>}
      {state.result && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
          <p>الوعاء الزكوي: <span className="num font-semibold">{fmt(state.result.zakatBase)}</span>{state.result.flooredAtProfit && " (لا يقل عن صافي الربح المعدّل)"}</p>
          <p className="mt-1 text-base">الزكاة التقديرية: <span className="num font-bold text-brand-700">{fmt(state.result.zakat)}</span></p>
          <p className="mt-2 text-xs text-slate-500">تقدير للتخطيط؛ الإقرار الرسمي يتبع اللائحة التنفيذية لجباية الزكاة.</p>
        </div>
      )}
    </form>
  );
}
