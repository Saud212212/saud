import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { msg } from "@/lib/messages";
import { Card } from "../../components";
import { disconnectStoreAction } from "../../module-actions";
import { Flash, Shell, Table } from "../../shell";
import { ConnectStore } from "./connect";

interface Conn { id: string; platform: "salla" | "zid"; name: string; externalStoreId: string | null; lastEventAt: string | null; webhookUrl: string }
interface Order { id: string; externalOrderId: string; orderNumber: string | null; status: string; reason: string | null; invoiceId: string | null; updatedAt: string }

const STATUS_AR: Record<string, [string, string]> = {
  ISSUED: ["صدرت الفاتورة", "text-emerald-700"], WAITING: ["بانتظار الدفع", "text-slate-500"], REVIEW: ["تحتاج مراجعة", "text-amber-700"],
  FAILED: ["فشل الإصدار", "text-rose-700"], PROCESSING: ["قيد المعالجة", "text-slate-500"],
};

/** Salla / Zid connections and their recent orders. / ربط المتاجر الإلكترونية وطلباتها. */
export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const { items } = await api<{ items: Conn[] }>("/v1/integrations/stores", { returnTo: "/settings/integrations" });
  const orders = await Promise.all(items.map((c) => api<{ items: Order[] }>(`/v1/integrations/stores/${c.id}/orders?limit=10`, { returnTo: "/settings/integrations" })));
  return (
    <Shell active="/settings" title="ربط المتاجر الإلكترونية">
      <Flash {...msg(sp)} />
      <Card title="ربط متجر جديد">
        <p className="mb-4 text-sm text-slate-600">كل طلب مدفوع في متجرك يتحول تلقائياً إلى فاتورة مبسطة موقّعة ومُبلَّغ عنها للهيئة، مرة واحدة فقط. نتحقق من أن إجمالي الفاتورة يساوي إجمالي الطلب؛ وإن اختلف أو كانت الضريبة غير 15٪ يُحجز الطلب للمراجعة بدل إصدار فاتورة خاطئة.</p>
        <ConnectStore />
      </Card>
      {items.map((c, i) => (
        <Card key={c.id} title={`${c.platform === "salla" ? "سلة" : "زد"} · ${c.name}`} className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
            <span>آخر إشعار: {c.lastEventAt ? date(c.lastEventAt) : "لم يصل بعد"}</span>
            <code dir="ltr" className="break-all text-xs">{c.webhookUrl}</code>
            <form action={disconnectStoreAction}><input type="hidden" name="id" value={c.id} /><button className="text-xs text-rose-700 hover:underline">فصل المتجر</button></form>
          </div>
          <Table head={["رقم الطلب", "الحالة", "ملاحظة", "التحديث"]} empty={(orders[i]?.items.length ?? 0) === 0}>
            {orders[i]?.items.map((o) => {
              const [label, tone] = STATUS_AR[o.status] ?? [o.status, ""];
              return (
                <tr key={o.id}>
                  <td className="num">{o.invoiceId ? <a className="text-brand-700 hover:underline" href={`/invoices/${o.invoiceId}`}>{o.orderNumber ?? o.externalOrderId}</a> : (o.orderNumber ?? o.externalOrderId)}</td>
                  <td className={tone}>{label}</td><td className="text-xs text-slate-500">{o.reason ?? ""}</td><td>{date(o.updatedAt)}</td>
                </tr>
              );
            })}
          </Table>
        </Card>
      ))}
    </Shell>
  );
}
