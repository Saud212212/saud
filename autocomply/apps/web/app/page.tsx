import Link from "next/link";
import { api } from "@/lib/api";
import { date, DEADLINE_AR, FINDING_AR, sar, STATUS_AR } from "@/lib/format";
import type { Dashboard, Invoice, Me } from "@/lib/types";
import { logoutAction } from "./actions";
import { Badge, Card, HealthGauge, Stat } from "./components";

/** Main dashboard (server component). / لوحة التحكم الرئيسية. */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ issued?: string }> }) {
  const [dash, me, invoices, sp] = await Promise.all([
    api<Dashboard>("/v1/dashboard"),
    api<Me>("/v1/auth/me"),
    api<{ items: Invoice[] }>("/v1/invoices?limit=10"),
    searchParams,
  ]);
  return (
    <div className="mx-auto max-w-7xl p-6">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{me.tenant?.legalNameAr}</h1>
          <p className="text-sm text-slate-500">
            الرقم الضريبي <span className="num">{me.tenant?.vatNumber}</span> · {me.user?.fullName}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/invoices/new" className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900">+ فاتورة جديدة</Link>
          <form action={logoutAction}><button className="rounded-lg border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-100">خروج</button></form>
        </div>
      </header>

      {sp.issued && <p className="mb-6 rounded-lg bg-emerald-50 p-3 text-emerald-800">تم إصدار الفاتورة وتوقيعها وإرسالها إلى الهيئة.</p>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="صحة الامتثال" className="lg:col-span-1">
          <HealthGauge score={dash.health.score} />
          {dash.health.findings.length > 0 ? (
            <ul className="mt-5 space-y-2">
              {dash.health.findings.map((f) => (
                <li key={f.code} className="flex items-start justify-between gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  <span>{FINDING_AR[f.code] ?? f.code}</span><span className="num shrink-0 font-semibold">-{f.points}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-5 text-sm text-emerald-700">لا توجد ملاحظات — منشأتك ملتزمة.</p>}
        </Card>

        <div className="grid gap-6 sm:grid-cols-2 lg:col-span-2">
          <Stat label="فواتير هذا الشهر" value={String(dash.stats.invoicesThisMonth)} />
          <Stat label="الإيرادات (بدون ضريبة)" value={sar(dash.stats.revenueThisMonth)} />
          <Stat label="ضريبة القيمة المضافة المحصّلة" value={sar(dash.stats.vatThisMonth)} hint="تُورَّد في الإقرار القادم" />
          <Stat label="مستحقات لدى العملاء" value={sar(dash.stats.outstanding)} />
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="المواعيد النظامية القادمة">
          <ul className="space-y-3">
            {dash.deadlines.map((d) => (
              <li key={d.kind} className="flex items-center justify-between">
                <div><p className="font-medium">{DEADLINE_AR[d.kind] ?? d.kind}</p><p className="text-xs text-slate-500">{date(d.dueDate)}</p></div>
                <Badge label={`${d.daysLeft} يوم`} tone={d.daysLeft <= 7 ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-700"} />
              </li>
            ))}
          </ul>
        </Card>
        <Card title="الاشتراك ووحدة الفوترة">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">الخطة</dt><dd className="font-medium">{dash.subscription?.planNameAr ?? "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">الحالة</dt><dd>{dash.subscription?.status === "TRIALING" ? "فترة تجريبية" : dash.subscription?.active ? "فعّال" : "منتهٍ"}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">ينتهي في</dt><dd>{dash.subscription ? date(dash.subscription.currentPeriodEnd) : "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">ربط فاتورة (ZATCA)</dt><dd>{dash.egs ? `${dash.egs.status} · ${dash.egs.environment}` : "غير مربوط"}</dd></div>
          </dl>
        </Card>
        <Card title="تنبيهات الفواتير">
          <p className="text-sm">مرفوضة: <span className="num font-bold text-rose-700">{dash.stats.rejected}</span></p>
          <p className="mt-2 text-sm">بانتظار الإرسال: <span className="num font-bold text-amber-700">{dash.stats.pendingRetry}</span></p>
        </Card>
      </div>

      <Card title="آخر الفواتير" className="mt-6 overflow-x-auto">
        {invoices.items.length === 0 ? <p className="text-sm text-slate-500">لا توجد فواتير بعد.</p> : (
          <table className="w-full text-sm">
            <thead className="text-slate-500"><tr className="border-b border-slate-200 text-right">
              <th className="py-2 font-medium">الرقم</th><th className="font-medium">النوع</th><th className="font-medium">العميل</th>
              <th className="font-medium">التاريخ</th><th className="font-medium">الإجمالي</th><th className="font-medium">الحالة</th>
            </tr></thead>
            <tbody>
              {invoices.items.map((i) => {
                const st = STATUS_AR[i.status] ?? { label: i.status, tone: "bg-slate-100" };
                return (
                  <tr key={i.id} className="border-b border-slate-100">
                    <td className="num py-2.5 text-right">{i.number}</td>
                    <td>{i.profile === "standard" ? "ضريبية" : "مبسطة"}</td>
                    <td>{i.customerName ?? "عميل نقدي"}</td>
                    <td>{date(i.issuedAt)}</td>
                    <td className="num text-right">{sar(i.totalInclVat)}</td>
                    <td><Badge label={st.label} tone={st.tone} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
