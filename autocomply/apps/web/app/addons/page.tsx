import Link from "next/link";
import { api } from "@/lib/api";
import { date, sar } from "@/lib/format";
import { ERROR_AR } from "@/lib/messages";
import { Card } from "../components";
import { orderAddonAction } from "../module-actions";
import { Shell, Table } from "../shell";

interface Item { sku: string; product: "consulting" | "report" | "course"; nameAr: string; descriptionAr: string; unitPrice: number; priceWithVat: number; maxQuantity: number }
interface Order { id: string; sku: string; product: string; quantity: number; amount: number; status: string; opsNote: string | null; hasResult: boolean; createdAt: string; details: Record<string, unknown> }

const STATUS: Record<string, [string, string]> = {
  PENDING: ["بانتظار الدفع", "text-slate-500"], PAID: ["مدفوع، قيد التجهيز", "text-amber-700"], SCHEDULED: ["تمت الجدولة", "text-brand-700"],
  FULFILLED: ["مكتمل", "text-emerald-700"], CANCELED: ["ملغى", "text-rose-700"],
};
const input = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
const button = "rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-900";

/** Add-on catalog and orders. / الخدمات الإضافية وطلباتها. */
export default async function AddonsPage({ searchParams }: { searchParams: Promise<{ error?: string; order?: string }> }) {
  const sp = await searchParams;
  const [catalog, { items: orders }] = await Promise.all([
    api<Item[]>("/v1/addons/catalog", { returnTo: "/addons" }),
    api<{ items: Order[] }>("/v1/addons/orders", { returnTo: "/addons" }),
  ]);
  const names = new Map(catalog.map((c) => [c.sku, c.nameAr]));
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  return (
    <Shell active="/addons" title="الخدمات الإضافية">
      {sp.error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{ERROR_AR[sp.error] ?? "تعذّر إتمام الطلب"}</p>}
      {sp.order && <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">شكراً لك. تظهر حالة الطلب أدناه بعد تأكيد الدفع من البوابة.</p>}
      <div className="grid gap-6 lg:grid-cols-2">
        {catalog.map((c) => (
          <Card key={c.sku} title={c.nameAr}>
            <p className="text-sm text-slate-600">{c.descriptionAr}</p>
            <p className="mt-2 text-sm"><span className="num text-lg font-bold">{sar(c.unitPrice)}</span> {c.product === "consulting" ? "للساعة" : c.product === "course" ? "للمشارك" : "للتقرير"} <span className="text-xs text-slate-500">+ ضريبة القيمة المضافة</span></p>
            <form action={orderAddonAction} className="mt-4 space-y-3">
              <input type="hidden" name="sku" value={c.sku} /><input type="hidden" name="product" value={c.product} />
              {c.product === "consulting" && (<>
                <label className="block text-sm">موضوع الاستشارة<textarea name="topic" required maxLength={1000} rows={2} className={input} /></label>
                <div className="grid grid-cols-3 gap-2">
                  {[1, 2, 3].map((n) => <label key={n} className="text-xs">موعد مفضل {n}<input name={`time${n}`} required={n === 1} maxLength={100} placeholder="الأحد 10 صباحاً" className={input} /></label>)}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-sm">عدد الساعات<input type="number" name="quantity" min={1} max={c.maxQuantity} defaultValue={1} className={input} /></label>
                  <label className="text-sm">جوال للتواصل (اختياري)<input name="phone" dir="ltr" pattern="\+?[0-9]{9,15}" className={input} /></label>
                </div>
              </>)}
              {c.product === "report" && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-sm">من<input type="date" name="from" required defaultValue={yearStart} className={input} /></label>
                  <label className="text-sm">إلى<input type="date" name="to" required defaultValue={today} max={today} className={input} /></label>
                </div>
              )}
              {c.product === "course" && (
                <label className="block text-sm">أسماء المشاركين (اسم في كل سطر، حتى {c.maxQuantity})<textarea name="attendees" required rows={3} className={input} /></label>
              )}
              <button className={button}>الطلب والدفع</button>
            </form>
          </Card>
        ))}
      </div>
      <Card title="طلباتي" className="mt-6">
        <Table head={["الخدمة", "الكمية", "المبلغ (شامل الضريبة)", "التاريخ", "الحالة", ""]} empty={orders.length === 0}>
          {orders.map((o) => {
            const [label, tone] = STATUS[o.status] ?? [o.status, ""];
            return (
              <tr key={o.id}>
                <td>{names.get(o.sku) ?? o.sku}{o.opsNote && <div className="text-xs text-slate-500">{o.opsNote}</div>}</td>
                <td className="num">{o.quantity}</td><td className="num">{sar(o.amount)}</td><td>{date(o.createdAt)}</td>
                <td className={tone}>{label}</td>
                <td>{o.product === "report" && (o.status === "FULFILLED" || o.status === "PAID") && <Link className="text-sm text-brand-700 hover:underline" href={`/addons/${o.id}`}>عرض التقرير</Link>}</td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </Shell>
  );
}
