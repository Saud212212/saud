import { tryApi } from "@/lib/api";
import { sar } from "@/lib/format";
import { Card } from "../components";
import { Locked, SEVERITY_TONE, Shell } from "../shell";
import { Chat } from "./chat";

interface Insights {
  anomalies: { invoiceId: string; code: string; severity: string; messageAr: string }[];
  predictions: { code: string; severity: string; inDays: number; messageAr: string }[];
  savings: { code: string; amount: number | null; messageAr: string }[];
}

/** AI brain: assistant + insights. / العقل الذكي: المساعد والتحليلات. */
export default async function AssistantPage() {
  const ins = await tryApi<Insights>("/v1/ai/insights", "/assistant");
  return (
    <Shell active="/assistant" title="المساعد الذكي">
      {!ins.ok ? <Locked code={ins.code} /> : (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card title="اسأل عن الامتثال" className="lg:col-span-3"><Chat /></Card>
          <div className="space-y-6 lg:col-span-2">
            <Card title="تنبؤات">
              {ins.data.predictions.length === 0 ? <p className="text-sm text-slate-500">لا توجد مخاطر متوقعة حالياً.</p> : (
                <ul className="space-y-2 text-sm">{ins.data.predictions.map((p) => <li key={p.code} className={`rounded-lg border p-3 ${SEVERITY_TONE[p.severity]}`}>{p.messageAr}</li>)}</ul>
              )}
            </Card>
            <Card title="فرص توفير نظامية">
              {ins.data.savings.length === 0 ? <p className="text-sm text-slate-500">لا توجد فرص حالياً.</p> : (
                <ul className="space-y-2 text-sm">{ins.data.savings.map((s) => (
                  <li key={s.code} className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{s.messageAr}{s.amount !== null && <span className="num mt-1 block font-semibold">{sar(s.amount)}</span>}</li>
                ))}</ul>
              )}
            </Card>
            <Card title={`أخطاء الفواتير (${ins.data.anomalies.length})`}>
              {ins.data.anomalies.length === 0 ? <p className="text-sm text-emerald-700">لم تُكتشف أخطاء في فواتير آخر 90 يوماً.</p> : (
                <ul className="space-y-2 text-sm">{ins.data.anomalies.slice(0, 20).map((a, i) => (
                  <li key={`${a.invoiceId}-${a.code}-${i}`}><a href={`/invoices/${a.invoiceId}`} className={`block rounded-lg border p-3 hover:opacity-90 ${SEVERITY_TONE[a.severity]}`}>{a.messageAr}</a></li>
                ))}</ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </Shell>
  );
}
