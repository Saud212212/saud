import { notFound } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { sar } from "@/lib/format";
import { SalesChart, SeriesTable, type MonthPoint } from "../../charts";
import { Card } from "../../components";
import { Shell, Table } from "../../shell";

interface Report {
  generatedAt: string;
  period: { from: string; to: string; days: number };
  company: { name: string; vatNumber: string } | null;
  totals: { sales: number; vat: number; collected: number; invoices: number; grossSales: number; collectionRatePct: number | null };
  monthly: MonthPoint[];
  vatReturn: { boxes: { box: number; labelAr: string; amount: number; vat: number }[]; totalOutputVat: number; totalInputVat: number; netVatDue: number };
  receivables: { outstanding: number; aging: { d0_30: number; d31_60: number; d61_90: number; d90plus: number }; dsoDays: number | null };
  topCustomers: { name: string; amount: number; sharePct: number; isCash?: boolean }[];
  health: { score: number; findings: { code: string; points: number; labelAr: string }[] };
  alerts: { severity: string; titleAr: string }[];
  savings: { code: string; amount?: number; messageAr: string }[];
  predictions: { code: string; severity: string; messageAr: string }[];
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl bg-slate-50 p-4"><div className="text-xs text-slate-500">{label}</div><div className="num mt-1 text-xl font-bold">{value}</div></div>
);

/** The paid financial analysis report, printable. / تقرير التحليل المالي المدفوع، قابل للطباعة. */
export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const order = await api<{ product: string; status: string; result: Report | null }>(`/v1/addons/orders/${id}`, { returnTo: "/addons" })
    .catch((e: unknown) => { if (e instanceof ApiError && e.status === 404) notFound(); throw e; });
  if (order.product !== "report" || !order.result) {
    return <Shell active="/addons" title="تقرير التحليل المالي"><Card><p className="text-sm">التقرير غير جاهز بعد؛ يظهر بعد تأكيد الدفع.</p></Card></Shell>;
  }
  const r = order.result;
  const vatBoxes = r.vatReturn.boxes.filter((b) => b.amount !== 0 || b.vat !== 0);
  return (
    <Shell active="/addons" title="تقرير التحليل المالي المعمّق">
      <p className="mb-4 text-sm text-slate-600">
        {r.company?.name} · الرقم الضريبي <span className="num">{r.company?.vatNumber}</span> · الفترة <span className="num">{r.period.from}</span> إلى <span className="num">{r.period.to}</span> · أُعدّ في <span className="num">{r.generatedAt.slice(0, 10)}</span>
        <span className="print:hidden"> · استخدم الطباعة في المتصفح لحفظه PDF.</span>
      </p>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="المبيعات قبل الضريبة" value={sar(r.totals.sales)} />
        <Stat label="ضريبة المخرجات" value={sar(r.totals.vat)} />
        <Stat label="المحصّل" value={sar(r.totals.collected)} />
        <Stat label="نسبة التحصيل" value={r.totals.collectionRatePct === null ? "—" : `${r.totals.collectionRatePct}%`} />
      </div>
      <Card title="المبيعات والتحصيل شهرياً" className="mt-6">
        <SalesChart data={r.monthly} />
        <details className="mt-3"><summary className="cursor-pointer text-sm text-brand-700">عرض الجدول</summary><SeriesTable data={r.monthly} /></details>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="الذمم المدينة وأعمارها">
          <Table head={["العمر", "المبلغ المستحق"]} empty={false}>
            <tr><td>حتى 30 يوماً</td><td className="num">{sar(r.receivables.aging.d0_30)}</td></tr>
            <tr><td>31 – 60 يوماً</td><td className="num">{sar(r.receivables.aging.d31_60)}</td></tr>
            <tr><td>61 – 90 يوماً</td><td className="num">{sar(r.receivables.aging.d61_90)}</td></tr>
            <tr><td>أكثر من 90 يوماً</td><td className="num font-semibold text-rose-700">{sar(r.receivables.aging.d90plus)}</td></tr>
            <tr><td className="font-semibold">الإجمالي</td><td className="num font-semibold">{sar(r.receivables.outstanding)}</td></tr>
          </Table>
          <p className="mt-2 text-sm text-slate-600">متوسط أيام التحصيل للفترة: <span className="num font-semibold">{r.receivables.dsoDays ?? "—"}</span> يوماً</p>
        </Card>
        <Card title="أكبر العملاء (تركّز الإيرادات)">
          <Table head={["العميل", "المبلغ شامل الضريبة", "الحصة"]} empty={r.topCustomers.length === 0}>
            {r.topCustomers.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{sar(c.amount)}</td><td className="num">{c.sharePct}%</td></tr>)}
          </Table>
          {r.topCustomers.some((c) => !c.isCash && c.sharePct >= 40) && <p className="mt-2 text-sm text-amber-700">أكثر من 40٪ من الإيرادات من عميل واحد: خطر تركّز يستحق المتابعة.</p>}
        </Card>
      </div>
      <Card title="إقرار ضريبة القيمة المضافة للفترة" className="mt-6">
        <Table head={["البند", "المبلغ", "الضريبة"]} empty={vatBoxes.length === 0}>
          {vatBoxes.map((b) => <tr key={b.box}><td>{b.box}. {b.labelAr}</td><td className="num">{sar(b.amount)}</td><td className="num">{sar(b.vat)}</td></tr>)}
          <tr><td className="font-semibold">صافي الضريبة المستحقة</td><td /><td className="num font-semibold">{sar(r.vatReturn.netVatDue)}</td></tr>
        </Table>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title={`مؤشر صحة الامتثال: ${r.health.score} من 100`}>
          <ul className="space-y-1 text-sm">
            {r.health.findings.length === 0 ? <li>لا توجد ملاحظات.</li> : r.health.findings.map((f) => <li key={f.code}>− {f.points}: {f.labelAr}</li>)}
          </ul>
        </Card>
        <Card title="فرص التوفير والتوقعات (الفترة الضريبية الحالية)">
          <ul className="space-y-2 text-sm">
            {[...r.savings.map((s) => s.messageAr), ...r.predictions.map((p) => p.messageAr)].map((m, i) => <li key={i}>• {m}</li>)}
            {r.savings.length + r.predictions.length === 0 && <li>لا توجد ملاحظات للفترة.</li>}
          </ul>
        </Card>
      </div>
      <p className="mt-6 text-xs text-slate-500">التقرير مبني على بيانات المنصة وقت إعداده، وهو أداة تحليل وليس رأياً محاسبياً أو ضريبياً معتمداً.</p>
    </Shell>
  );
}
