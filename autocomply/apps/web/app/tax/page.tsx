import { tryApi } from "@/lib/api";
import { date, sar } from "@/lib/format";
import { msg } from "@/lib/messages";
import type { Purchase, VatReturn } from "@/lib/types";
import { Card, Check, Field, Select, Stat, Submit } from "../components";
import { addPurchaseAction, addWhtAction, deletePurchaseAction } from "../module-actions";
import { Flash, Locked, Shell, Table } from "../shell";
import { CaptureForm, ZakatForm } from "./forms";

interface Wht { items: { id: string; payeeName: string; country: string; type: string; amount: number; tax: number; paidAt: string }[]; totalTax: number; dueDate: string }
interface WhtType { type: string; rateBp: number; labelAr: string }

const TYPE_AR: Record<string, string> = { DOMESTIC: "محلية", IMPORT_CUSTOMS: "استيراد (ضريبة الجمارك)", IMPORT_REVERSE_CHARGE: "استيراد (احتساب عكسي)" };

/** Tax & zakat module. / وحدة الضريبة والزكاة. */
export default async function TaxPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; period?: string }> }) {
  const sp = await searchParams;
  const period = sp.period === "previous" ? "previous" : "current";
  const month = new Date().toISOString().slice(0, 7);
  const [vr, purchases, wht, types] = await Promise.all([
    tryApi<VatReturn>(`/v1/tax/vat-return?period=${period}`, "/tax"), tryApi<{ items: Purchase[] }>(`/v1/tax/purchases?period=${period}`, "/tax"),
    tryApi<Wht>(`/v1/tax/wht?period=${month}`, "/tax"), tryApi<WhtType[]>("/v1/tax/wht/types", "/tax"),
  ]);
  return (
    <Shell active="/tax" title="الضريبة والزكاة">
      <Flash {...msg(sp)} />
      {!vr.ok ? <Locked code={vr.code} /> : (<>
        <div className="mb-4 flex gap-2 text-sm">
          <a href="/tax" className={`rounded-lg px-3 py-1.5 ${period === "current" ? "bg-brand-700 text-white" : "border border-slate-300"}`}>الفترة الحالية</a>
          <a href="/tax?period=previous" className={`rounded-lg px-3 py-1.5 ${period === "previous" ? "bg-brand-700 text-white" : "border border-slate-300"}`}>الفترة السابقة</a>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="ضريبة المخرجات" value={sar(vr.data.totalOutputVat)} />
          <Stat label="ضريبة المدخلات القابلة للخصم" value={sar(vr.data.totalInputVat)} />
          <Stat label="صافي المستحق" value={sar(vr.data.netVatDue)} hint={vr.data.dueDate ? `آخر موعد ${date(vr.data.dueDate)}` : undefined} />
          <Stat label="ضريبة مدخلات غير قابلة للخصم" value={sar(vr.data.nonDeductibleInputVat)} hint="مشتريات بلا فاتورة ضريبية صحيحة" />
        </div>

        <Card title={`مسودة إقرار ضريبة القيمة المضافة (${date(vr.data.periodStart)} – ${date(vr.data.periodEnd)})`} className="mt-6">
          <Table head={["الخانة", "البيان", "المبلغ", "التعديلات", "الضريبة"]}>
            {vr.data.boxes.map((b) => (
              <tr key={b.box} className={[6, 12, 13, 16].includes(b.box) ? "bg-slate-50 font-semibold" : ""}>
                <td className="num">{b.box}</td><td>{b.labelAr}</td>
                <td className="num">{b.box >= 13 ? "" : sar(b.amount)}</td><td className="num">{b.box >= 13 ? "" : sar(b.adjustment)}</td><td className="num">{sar(b.vat)}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-xs text-slate-500">مسودة للمراجعة. يُقدَّم الإقرار ويُسدَّد عبر بوابة هيئة الزكاة والضريبة والجمارك.</p>
        </Card>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card title="قراءة فاتورة مورد آلياً (QR أو صورة)"><CaptureForm /></Card>
          <Card title="إضافة مشتريات">
            <form action={addPurchaseAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="اسم المورد" name="supplierName" />
              <Field label="الرقم الضريبي للمورد" name="supplierVatNumber" pattern="3[0-9]{13}3" dir="ltr" required={false} />
              <Field label="رقم الفاتورة" name="invoiceNumber" dir="ltr" required={false} />
              <Field label="التاريخ" name="issueDate" type="date" />
              <Select label="النوع" name="type" options={Object.entries(TYPE_AR)} />
              <Select label="الفئة" name="category" options={[["S", "أساسية 15٪"], ["Z", "صفرية"], ["E", "معفاة"], ["O", "خارج النطاق"]]} />
              <Field label="المبلغ قبل الضريبة" name="netAmount" type="number" step="0.01" min="0" dir="ltr" />
              <Field label="الضريبة" name="vatAmount" type="number" step="0.01" min="0" dir="ltr" required={false} />
              <div className="sm:col-span-2"><Submit>حفظ</Submit></div>
            </form>
          </Card>
        </div>

        <Card title="مشتريات الفترة" className="mt-6">
          {!purchases.ok ? <Locked code={purchases.code} /> : (
            <Table head={["المورد", "التاريخ", "النوع", "الصافي", "الضريبة", "قابلة للخصم", ""]} empty={purchases.data.items.length === 0}>
              {purchases.data.items.map((p) => (
                <tr key={p.id}>
                  <td>{p.supplierName}<span className="num block text-xs text-slate-400">{p.supplierVatNumber ?? "بدون رقم ضريبي"}</span></td>
                  <td>{date(p.issueDate)}</td><td className="text-xs">{TYPE_AR[p.type]}</td>
                  <td className="num">{sar(p.netAmount)}</td><td className="num">{sar(p.vatAmount)}</td>
                  <td>{p.deductible ? "نعم" : <span className="text-rose-700">لا</span>}</td>
                  <td><form action={deletePurchaseAction}><input type="hidden" name="id" value={p.id} /><button className="text-xs text-rose-700 hover:underline">حذف</button></form></td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </>)}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="ضريبة الاستقطاع (هذا الشهر)">
          {!wht.ok ? <Locked code={wht.code} /> : (<>
            <p className="mb-3 text-sm">المستحق: <span className="num font-bold">{sar(wht.data.totalTax)}</span> قبل {date(wht.data.dueDate)}</p>
            <Table head={["المستفيد", "الدولة", "المبلغ", "الضريبة"]} empty={wht.data.items.length === 0}>
              {wht.data.items.map((w) => <tr key={w.id}><td>{w.payeeName}</td><td className="num">{w.country}</td><td className="num">{sar(w.amount)}</td><td className="num">{sar(w.tax)}</td></tr>)}
            </Table>
            {types.ok && (
              <form action={addWhtAction} className="mt-4 grid gap-3 sm:grid-cols-2">
                <Field label="المستفيد (غير مقيم)" name="payeeName" />
                <Field label="رمز الدولة (مثل FR)" name="country" pattern="[A-Za-z]{2}" dir="ltr" />
                <Select label="نوع الدفعة" name="type" options={types.data.map((t) => [t.type, `${t.labelAr} (${t.rateBp / 100}٪)`] as const)} />
                <Field label="المبلغ" name="amount" type="number" step="0.01" min="0" dir="ltr" />
                <Field label="تاريخ الدفع" name="paidAt" type="date" />
                <Field label="نسبة الاتفاقية ٪ (اختياري)" name="treatyRatePct" type="number" step="0.01" min="0" max="20" dir="ltr" required={false} />
                <Check label="طرف مرتبط" name="relatedParty" />
                <div className="sm:col-span-2"><Submit>تسجيل الدفعة</Submit></div>
              </form>
            )}
          </>)}
        </Card>
        <Card title="تقدير الزكاة"><ZakatForm /></Card>
      </div>
    </Shell>
  );
}
