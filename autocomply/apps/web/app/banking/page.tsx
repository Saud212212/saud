import { tryApi } from "@/lib/api";
import { date, sar } from "@/lib/format";
import { msg } from "@/lib/messages";
import type { BankTx } from "@/lib/types";
import { Card, Stat, Submit } from "../components";
import { importStatementAction, reconcileAction } from "../module-actions";
import { Flash, Locked, Shell, Table } from "../shell";

interface CashFlow { openingBalance: number; weeks: { weekStart: string; inflow: number; outflow: number; closingBalance: number }[]; lowBalanceWeek: string | null; ageing: { current: number; d1_30: number; d31_60: number; d61_90: number; d90plus: number } }

/** Banking, reconciliation and cash flow. / البنوك والمطابقة والتدفق النقدي. */
export default async function BankingPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const [ob, cf, tx] = await Promise.all([
    tryApi<{ available: boolean; noteAr: string | null }>("/v1/banking/open-banking", "/banking"),
    tryApi<CashFlow>("/v1/banking/cashflow", "/banking"),
    tryApi<{ items: BankTx[] }>("/v1/banking/transactions?limit=50", "/banking"),
  ]);
  const maxAbs = cf.ok ? Math.max(1, ...cf.data.weeks.map((w) => Math.abs(w.closingBalance))) : 1;
  return (
    <Shell active="/banking" title="البنوك والتدفق النقدي">
      <Flash {...msg(sp)} />
      {!ob.ok ? <Locked code={ob.code} /> : (<>
        {!ob.data.available && <p className="mb-6 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">{ob.data.noteAr}</p>}
        {cf.ok && (<>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="الرصيد الافتتاحي" value={sar(cf.data.openingBalance)} hint="يُضبط من الإعدادات" />
            <Stat label="مستحقات جارية" value={sar(cf.data.ageing.current)} />
            <Stat label="متأخرة حتى 60 يوماً" value={sar(cf.data.ageing.d1_30 + cf.data.ageing.d31_60)} />
            <Stat label="متأخرة أكثر من 60 يوماً" value={sar(cf.data.ageing.d61_90 + cf.data.ageing.d90plus)} />
          </div>
          <Card title="التدفق النقدي المتوقع (8 أسابيع)" className="mt-6">
            {cf.data.lowBalanceWeek && <p className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">تنبيه: الرصيد المتوقع يصبح سالباً في أسبوع {date(cf.data.lowBalanceWeek)}.</p>}
            <div className="flex h-48 items-center gap-2" role="img" aria-label="الرصيد المتوقع أسبوعياً">
              {cf.data.weeks.map((w) => {
                const h = Math.round((Math.abs(w.closingBalance) / maxAbs) * 45);
                return (
                  <div key={w.weekStart} className="flex h-full flex-1 flex-col items-center justify-center" title={`${date(w.weekStart)}: ${sar(w.closingBalance)}`}>
                    <div className="flex h-1/2 w-full items-end justify-center">{w.closingBalance >= 0 && <div className="w-3/4 rounded-t bg-brand-600" style={{ height: `${h * 2}%` }} />}</div>
                    <div className="flex h-1/2 w-full items-start justify-center border-t border-slate-300">{w.closingBalance < 0 && <div className="w-3/4 rounded-b bg-rose-500" style={{ height: `${h * 2}%` }} />}</div>
                  </div>
                );
              })}
            </div>
            <Table head={["الأسبوع", "داخل", "خارج", "الرصيد"]}>
              {cf.data.weeks.map((w) => <tr key={w.weekStart}><td>{date(w.weekStart)}</td><td className="num">{sar(w.inflow)}</td><td className="num">{sar(w.outflow)}</td><td className={`num ${w.closingBalance < 0 ? "text-rose-700" : ""}`}>{sar(w.closingBalance)}</td></tr>)}
            </Table>
          </Card>
        </>)}
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card title="استيراد كشف حساب (CSV)">
            <form action={importStatementAction} className="space-y-3">
              <input name="file" type="file" accept=".csv,text/csv" className="text-sm" />
              <textarea name="csv" rows={4} dir="ltr" placeholder="Date,Description,Amount,Reference" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <p className="text-xs text-slate-500">أعمدة مقبولة: التاريخ، الوصف، المبلغ (أو مدين ودائن)، المرجع — بالعربي أو الإنجليزي.</p>
              <Submit>استيراد</Submit>
            </form>
            <form action={reconcileAction} className="mt-4"><Submit tone="secondary">مطابقة تلقائية مع الفواتير</Submit></form>
          </Card>
          <Card title="آخر الحركات" className="lg:col-span-2">
            {!tx.ok ? <Locked code={tx.code} /> : (
              <Table head={["التاريخ", "الوصف", "المبلغ", "المطابقة"]} empty={tx.data.items.length === 0}>
                {tx.data.items.map((t) => (
                  <tr key={t.id}><td>{date(t.bookedAt)}</td><td>{t.description}</td><td className={`num ${t.amount < 0 ? "text-rose-700" : "text-emerald-700"}`}>{sar(t.amount)}</td>
                    <td>{t.matchedInvoiceId ? <a className="text-brand-700 hover:underline" href={`/invoices/${t.matchedInvoiceId}`}>فاتورة مطابقة</a> : "—"}</td></tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      </>)}
    </Shell>
  );
}
