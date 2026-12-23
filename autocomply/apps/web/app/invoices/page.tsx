import Link from "next/link";
import { api } from "@/lib/api";
import { date, sar, STATUS_AR } from "@/lib/format";
import type { Invoice } from "@/lib/types";
import { Badge, Card } from "../components";
import { ERROR_AR } from "@/lib/messages";
import { Shell, Table } from "../shell";

const KIND_AR: Record<string, string> = { invoice: "فاتورة", credit_note: "إشعار دائن", debit_note: "إشعار مدين" };

/** E-invoices list. / قائمة الفواتير الإلكترونية. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ page?: string; error?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const [{ items }, archive] = await Promise.all([
    api<{ items: Invoice[] }>(`/v1/invoices?limit=25&offset=${(page - 1) * 25}`, { returnTo: "/invoices" }),
    api<{ archived: number; pending: number }>("/v1/invoices/archive-status", { returnTo: "/invoices" }),
  ]);
  const riyadhToday = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const monthStart = `${riyadhToday.slice(0, 8)}01`;
  const input = "rounded-lg border border-slate-300 px-3 py-2 text-sm";
  return (
    <Shell active="/invoices" title="الفوترة الإلكترونية"
      actions={<Link href="/invoices/new" className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900">+ فاتورة جديدة</Link>}>
      <Card>
        <Table head={["الرقم", "المستند", "النوع", "العميل", "التاريخ", "الإجمالي", "المدفوع", "الحالة"]} empty={items.length === 0}>
          {items.map((i) => {
            const st = STATUS_AR[i.status] ?? { label: i.status, tone: "bg-slate-100" };
            return (
              <tr key={i.id}>
                <td className="num"><Link className="text-brand-700 hover:underline" href={`/invoices/${i.id}`}>{i.number}</Link></td>
                <td>{KIND_AR[i.kind] ?? i.kind}</td>
                <td>{i.profile === "standard" ? "ضريبية" : "مبسطة"}</td>
                <td>{i.customerName ?? "عميل نقدي"}</td>
                <td>{date(i.issuedAt)}</td>
                <td className="num">{sar(i.totalInclVat)}</td>
                <td className="num">{sar(i.amountPaid)}</td>
                <td><Badge label={st.label} tone={st.tone} /></td>
              </tr>
            );
          })}
        </Table>
        <div className="mt-4 flex justify-between text-sm">
          {page > 1 ? <Link className="text-brand-700 hover:underline" href={`/invoices?page=${page - 1}`}>→ السابق</Link> : <span />}
          {items.length === 25 && <Link className="text-brand-700 hover:underline" href={`/invoices?page=${page + 1}`}>التالي ←</Link>}
        </div>
      </Card>
      <Card title="الأرشيف والتصدير" className="mt-6">
        <p className="text-sm text-slate-600">
          تُحفظ كل فاتورة معتمدة 7 سنوات في أرشيف لا يمكن تعديله أو حذفه (النظام يشترط 6 سنوات على الأقل).
          المؤرشف: <span className="num font-semibold">{archive.archived}</span>
          {archive.pending > 0 && <> · بانتظار الأرشفة: <span className="num">{archive.pending}</span> (تتم تلقائياً كل 15 دقيقة)</>}
        </p>
        <form action="/download/invoices" method="get" className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">من<input type="date" name="from" required defaultValue={monthStart} className={`mt-1 block ${input}`} /></label>
          <label className="text-sm">إلى<input type="date" name="to" required defaultValue={riyadhToday} className={`mt-1 block ${input}`} /></label>
          <button className="rounded-lg border border-brand-700 px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">تنزيل ZIP (ملفات XML الموقعة + ملخص CSV)</button>
        </form>
        {sp.error && <p role="alert" className="mt-2 text-sm text-rose-700">{ERROR_AR[sp.error] ?? "تعذّر التصدير"}</p>}
        <p className="mt-2 text-xs text-slate-500">حتى سنة واحدة و2000 فاتورة في الملف الواحد؛ لفترات أطول صدّر على دفعات.</p>
      </Card>
    </Shell>
  );
}
