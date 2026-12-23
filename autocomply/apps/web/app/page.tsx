import Link from "next/link";
import { api } from "@/lib/api";
import { date, sar, STATUS_AR } from "@/lib/format";
import type { Dashboard, Invoice, Me, Overview } from "@/lib/types";
import { SalesChart, SeriesTable, VatChart, type MonthPoint } from "./charts";
import { Badge, Card, HealthGauge, Stat } from "./components";
import { SEVERITY_TONE, Shell, Table } from "./shell";

/** Main dashboard (server component). / لوحة التحكم الرئيسية. */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ issued?: string }> }) {
  const [dash, me, overview, invoices, series, sp] = await Promise.all([
    api<Dashboard>("/v1/dashboard"),
    api<Me>("/v1/auth/me"),
    api<Overview>("/v1/compliance/overview"),
    api<{ items: Invoice[] }>("/v1/invoices?limit=8"),
    api<{ months: MonthPoint[] }>("/v1/dashboard/series?months=12"),
    searchParams,
  ]);
  return (
    <Shell active="/" title={me.tenant?.legalNameAr ?? "لوحة التحكم"}
      actions={<Link href="/invoices/new" className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900">+ فاتورة جديدة</Link>}>
      <p className="-mt-4 mb-6 text-sm text-slate-500">الرقم الضريبي <span className="num">{me.tenant?.vatNumber}</span> · {me.user?.fullName}</p>
      {sp.issued && <p className="mb-6 rounded-lg bg-emerald-50 p-3 text-emerald-800">تم إصدار الفاتورة وتوقيعها وإرسالها إلى الهيئة.</p>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="صحة الامتثال (كل الوحدات)">
          <HealthGauge score={overview.health.score} />
          {overview.health.findings.length > 0 ? (
            <ul className="mt-5 space-y-2">
              {overview.health.findings.map((f) => (
                <li key={f.code} className="flex items-start justify-between gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  <span>{f.labelAr}</span><span className="num shrink-0 font-semibold">-{f.points}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-5 text-sm text-emerald-700">لا توجد ملاحظات — منشأتك ملتزمة.</p>}
        </Card>
        <div className="grid gap-6 sm:grid-cols-2 lg:col-span-2">
          <Stat label="فواتير هذا الشهر" value={String(dash.stats.invoicesThisMonth)} />
          <Stat label="الإيرادات (بدون ضريبة)" value={sar(dash.stats.revenueThisMonth)} />
          <Stat label="صافي ضريبة القيمة المضافة للفترة" value={sar(overview.vat.netVatDue)} hint={`يُسدَّد قبل ${date(overview.vat.dueDate)}`} />
          <Stat label="نسبة التوطين" value={`${overview.nitaqat.ratePct}٪`} hint={`${overview.employees} موظف نشط`} />
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="المبيعات والتحصيل — آخر 12 شهراً">
          <SalesChart data={series.months} />
          <SeriesTable data={series.months} />
        </Card>
        <Card title="ضريبة القيمة المضافة على المبيعات — شهرياً">
          <VatChart data={series.months} />
        </Card>
      </div>

      <Card title={`التنبيهات (${overview.alerts.length})`} className="mt-6">
        {overview.alerts.length === 0 ? <p className="text-sm text-emerald-700">لا توجد تنبيهات.</p> : (
          <ul className="grid gap-2 md:grid-cols-2">
            {overview.alerts.map((a, i) => (
              <li key={`${a.code}-${i}`}>
                <Link href={a.link} className={`flex items-start justify-between gap-3 rounded-lg border p-3 text-sm hover:opacity-90 ${SEVERITY_TONE[a.severity]}`}>
                  <span>{a.titleAr}</span>
                  {a.daysLeft !== null && <span className="num shrink-0 font-semibold">{a.daysLeft < 0 ? `متأخر ${-a.daysLeft} يوم` : `${a.daysLeft} يوم`}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="الاشتراك ووحدة الفوترة">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">الخطة</dt><dd className="font-medium">{dash.subscription?.planNameAr ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">الحالة</dt><dd>{dash.subscription?.status === "TRIALING" ? "فترة تجريبية" : dash.subscription?.active ? "فعّال" : "منتهٍ"}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">ينتهي في</dt><dd>{dash.subscription ? date(dash.subscription.currentPeriodEnd) : "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">ربط فاتورة (ZATCA)</dt><dd>{dash.egs ? `${dash.egs.status} · ${dash.egs.environment}` : "غير مربوط"}</dd></div>
          </dl>
        </Card>
        <Card title="حالة الفواتير">
          <div className="grid grid-cols-3 gap-3 text-center text-sm">
            <div><p className="num text-2xl font-bold text-rose-700">{dash.stats.rejected}</p><p className="text-slate-500">مرفوضة</p></div>
            <div><p className="num text-2xl font-bold text-amber-700">{dash.stats.pendingRetry}</p><p className="text-slate-500">بانتظار الإرسال</p></div>
            <div><p className="num text-lg font-bold">{sar(dash.stats.outstanding)}</p><p className="text-slate-500">مستحقات</p></div>
          </div>
        </Card>
      </div>

      <Card title="آخر الفواتير" className="mt-6">
        <Table head={["الرقم", "النوع", "العميل", "التاريخ", "الإجمالي", "الحالة"]} empty={invoices.items.length === 0}>
          {invoices.items.map((i) => {
            const st = STATUS_AR[i.status] ?? { label: i.status, tone: "bg-slate-100" };
            return (
              <tr key={i.id}>
                <td className="num text-right"><Link className="text-brand-700 hover:underline" href={`/invoices/${i.id}`}>{i.number}</Link></td>
                <td>{i.profile === "standard" ? "ضريبية" : "مبسطة"}</td>
                <td>{i.customerName ?? "عميل نقدي"}</td>
                <td>{date(i.issuedAt)}</td>
                <td className="num text-right">{sar(i.totalInclVat)}</td>
                <td><Badge label={st.label} tone={st.tone} /></td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </Shell>
  );
}
