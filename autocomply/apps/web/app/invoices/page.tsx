import Link from "next/link";
import { api } from "@/lib/api";
import { date, sar, STATUS_AR } from "@/lib/format";
import type { Invoice } from "@/lib/types";
import { Badge, Card } from "../components";
import { Shell, Table } from "../shell";

const KIND_AR: Record<string, string> = { invoice: "فاتورة", credit_note: "إشعار دائن", debit_note: "إشعار مدين" };

/** E-invoices list. / قائمة الفواتير الإلكترونية. */
export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const { items } = await api<{ items: Invoice[] }>(`/v1/invoices?limit=25&offset=${(page - 1) * 25}`, { returnTo: "/invoices" });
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
    </Shell>
  );
}
