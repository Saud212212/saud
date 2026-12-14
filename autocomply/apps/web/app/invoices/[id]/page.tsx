import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { tryApi } from "@/lib/api";
import { date, sar, STATUS_AR } from "@/lib/format";
import { msg } from "@/lib/messages";
import { zatcaHint } from "@/lib/zatca-hints";
import { Badge, Card, Field, Select, Submit } from "../../components";
import { creditNoteAction } from "../../module-actions";
import { Flash, Shell, Table } from "../../shell";
import { PrintButton } from "./print-button";

interface Detail {
  id: string; number: string; uuid: string; profile: "standard" | "simplified"; kind: string; status: string; icv: number; issuedAt: string; qr: string;
  totalExclVat: number; totalVat: number; totalInclVat: number; amountPaid: number; billingReference: string | null; noteReason: string | null;
  customer: { registrationName: string; vatNumber: string | null } | null;
  seller: { name: string; vatNumber: string; crNumber: string | null; address: { street: string; buildingNumber: string; citySubdivision: string; city: string; postalZone: string } };
  lines: { name: string; quantity: number; unitPrice: number; discount: number; vatRateBp: number; netAmount: number; vatAmount: number }[];
  zatcaResponse: { warnings?: { message: string }[]; errors?: { code: string; message: string }[] } | null;
}

const TITLE: Record<string, Record<string, string>> = {
  standard: { invoice: "فاتورة ضريبية", credit_note: "إشعار دائن", debit_note: "إشعار مدين" },
  simplified: { invoice: "فاتورة ضريبية مبسطة", credit_note: "إشعار دائن مبسط", debit_note: "إشعار مدين مبسط" },
};

/** Printable invoice with its ZATCA QR, plus credit/debit note issuance. / الفاتورة للطباعة مع رمز QR. */
export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const r = await tryApi<Detail>(`/v1/invoices/${id}/detail`, `/invoices/${id}`);
  if (!r.ok) notFound();
  const inv = r.data;
  const qrSvg = await QRCode.toString(inv.qr, { type: "svg", errorCorrectionLevel: "M", margin: 1, width: 160 });
  const st = STATUS_AR[inv.status] ?? { label: inv.status, tone: "bg-slate-100" };
  return (
    <Shell active="/invoices" title={`${TITLE[inv.profile]?.[inv.kind] ?? "فاتورة"} ${inv.number}`} actions={<PrintButton />}>
      <Flash {...msg(sp)} />
      <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-slate-200 pb-5">
          <div className="space-y-1 text-sm">
            <h2 className="text-xl font-bold">{inv.seller.name}</h2>
            <p>الرقم الضريبي: <span className="num">{inv.seller.vatNumber}</span></p>
            {inv.seller.crNumber && <p>السجل التجاري: <span className="num">{inv.seller.crNumber}</span></p>}
            <p className="text-slate-500">{inv.seller.address.street} {inv.seller.address.buildingNumber}، {inv.seller.address.citySubdivision}، {inv.seller.address.city} {inv.seller.address.postalZone}</p>
          </div>
          <div className="flex items-start gap-4">
            <dl className="space-y-1 text-sm">
              <div><dt className="inline text-slate-500">رقم المستند: </dt><dd className="num inline">{inv.number}</dd></div>
              <div><dt className="inline text-slate-500">التاريخ: </dt><dd className="inline">{date(inv.issuedAt)}</dd></div>
              <div><dt className="inline text-slate-500">العدّاد: </dt><dd className="num inline">{inv.icv}</dd></div>
              {inv.billingReference && <div><dt className="inline text-slate-500">مرجع الفاتورة الأصلية: </dt><dd className="num inline">{inv.billingReference}</dd></div>}
              <div className="print:hidden"><Badge label={st.label} tone={st.tone} /></div>
            </dl>
            <div className="h-40 w-40 shrink-0" aria-label="رمز QR للفاتورة" dangerouslySetInnerHTML={{ __html: qrSvg }} />
          </div>
        </header>
        {inv.customer && (
          <p className="mt-4 text-sm">المشتري: <span className="font-medium">{inv.customer.registrationName}</span>{inv.customer.vatNumber && <> · الرقم الضريبي <span className="num">{inv.customer.vatNumber}</span></>}</p>
        )}
        <div className="mt-4">
          <Table head={["البند", "الكمية", "سعر الوحدة", "الخصم", "الصافي", "الضريبة", "الإجمالي"]}>
            {inv.lines.map((l, i) => (
              <tr key={i}><td>{l.name}</td><td className="num">{l.quantity}</td><td className="num">{sar(l.unitPrice)}</td><td className="num">{sar(l.discount)}</td>
                <td className="num">{sar(l.netAmount)}</td><td className="num">{sar(l.vatAmount)} <span className="text-xs text-slate-400">({l.vatRateBp / 100}٪)</span></td><td className="num">{sar(l.netAmount + l.vatAmount)}</td></tr>
            ))}
          </Table>
        </div>
        <dl className="ms-auto mt-4 max-w-xs space-y-1 text-sm">
          <div className="flex justify-between"><dt>الإجمالي غير شامل الضريبة</dt><dd className="num">{sar(inv.totalExclVat)}</dd></div>
          <div className="flex justify-between"><dt>ضريبة القيمة المضافة</dt><dd className="num">{sar(inv.totalVat)}</dd></div>
          <div className="flex justify-between border-t border-slate-200 pt-1 text-base font-bold"><dt>الإجمالي شامل الضريبة</dt><dd className="num">{sar(inv.totalInclVat)}</dd></div>
        </dl>
        {inv.noteReason && <p className="mt-4 text-sm">سبب الإصدار: {inv.noteReason}</p>}
      </article>

      {inv.zatcaResponse?.errors && inv.zatcaResponse.errors.length > 0 && (
        <Card title="ملاحظات الهيئة" className="mt-6 print:hidden">
          <ul className="space-y-2 text-sm text-rose-800">{inv.zatcaResponse.errors.map((e, i) => (
            <li key={i}><span className="num">{e.code}</span>: <span dir="ltr">{e.message}</span>{zatcaHint(e.message) && <p className="mt-1 text-slate-700">الحل المقترح: {zatcaHint(e.message)}</p>}</li>
          ))}</ul>
          <p className="mt-3 text-xs text-slate-500">الفاتورة المرفوضة لا تُعدَّل؛ صحّح البيانات وأصدر فاتورة جديدة.</p>
        </Card>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2 print:hidden">
        <Card title="ملفات">
          <a className="text-sm font-medium text-brand-700 hover:underline" href={`/download?p=/v1/invoices/${inv.id}/xml`}>تنزيل XML الموقّع (UBL 2.1)</a>
        </Card>
        {inv.kind === "invoice" && inv.status !== "REJECTED" && (
          <Card title="إصدار إشعار دائن أو مدين">
            <form action={creditNoteAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="invoiceId" value={inv.id} />
              <input type="hidden" name="number" value={inv.number} />
              <input type="hidden" name="profile" value={inv.profile} />
              {inv.customer && <><input type="hidden" name="buyerName" value={inv.customer.registrationName} />{inv.customer.vatNumber && <input type="hidden" name="buyerVat" value={inv.customer.vatNumber} />}</>}
              <Select label="النوع" name="kind" options={[["credit_note", "إشعار دائن (تخفيض/مرتجع)"], ["debit_note", "إشعار مدين (زيادة)"]]} />
              <Field label="المبلغ قبل الضريبة" name="amount" type="number" step="0.01" min="0.01" dir="ltr" />
              <Field label="وصف البند" name="lineName" defaultValue={inv.lines[0]?.name ?? ""} />
              <Field label="سبب الإصدار" name="reason" />
              <div className="sm:col-span-2"><Submit>إصدار وإرسال للهيئة</Submit></div>
            </form>
            {inv.profile === "standard" && <p className="mt-2 text-xs text-slate-500">الإشعار للفاتورة الضريبية يتطلب عنوان المشتري؛ أصدره من صفحة الفاتورة الجديدة إن لزم.</p>}
          </Card>
        )}
      </div>
    </Shell>
  );
}
