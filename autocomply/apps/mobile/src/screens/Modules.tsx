import { RefreshControl, ScrollView, Text, View } from "react-native";
import { sar } from "../client";
import { ageingTotal, daysLabel, EXPIRY_AR } from "../logic";
import { Card, ErrorBox, Row, s, Stat, useApi, type ScreenProps } from "../ui";

/**
 * Read-only module screens: tax, HR (GOSI + Nitaqat + payroll), licenses, cash flow.
 * Data entry stays on the web dashboard; the phone is for checking status and acting on alerts.
 * شاشات الوحدات للاطلاع؛ الإدخال يبقى في لوحة التحكم على الويب.
 */
function Screen({ title, loading, reload, error, children }: { title: string; loading: boolean; reload: () => void; error: string | null; children: React.ReactNode }) {
  return (
    <ScrollView contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
      <Text style={s.h1}>{title}</Text>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {children}
    </ScrollView>
  );
}

interface VatReturn { periodStart: string; periodEnd: string; dueDate: string; boxes: { box: number; labelAr: string; amount: number; vat: number }[]; totalOutputVat: number; totalInputVat: number; netVatDue: number; nonDeductibleInputVat: number }

export function Tax({ client, onExpired }: ScreenProps) {
  const { data: r, error, loading, reload } = useApi<VatReturn>(client, onExpired, "/v1/tax/vat-return");
  const days = r ? Math.ceil((new Date(r.dueDate).getTime() - Date.now()) / 86_400_000) : 0;
  return (
    <Screen title="الضريبة والزكاة" {...{ loading, reload, error }}>
      {r && (<>
        <View style={s.pair}>
          <Stat label="صافي الضريبة المستحقة" value={sar(r.netVatDue)} />
          <Stat label="موعد الإقرار" value={daysLabel(days)} tone={days <= 7 ? "bad" : days <= 15 ? "warn" : "ok"} />
        </View>
        <Card title="مسودة الإقرار">
          <Row label="الفترة" value={`${r.periodStart.slice(0, 10)} – ${r.periodEnd.slice(0, 10)}`} />
          <Row label="آخر موعد للتقديم والسداد" value={r.dueDate.slice(0, 10)} bold />
          {r.boxes.filter((b) => b.amount !== 0 || b.vat !== 0).map((b) => <Row key={b.box} label={`${b.box}. ${b.labelAr}`} value={sar(b.vat)} />)}
          <Row label="ضريبة المخرجات" value={sar(r.totalOutputVat)} />
          <Row label="ضريبة المدخلات" value={sar(r.totalInputVat)} />
          <Row label="الصافي" value={sar(r.netVatDue)} bold />
        </Card>
        {r.nonDeductibleInputVat > 0 && <ErrorBox message={`${sar(r.nonDeductibleInputVat)} ضريبة مدخلات غير قابلة للخصم لعدم وجود فواتير ضريبية صحيحة من الموردين.`} />}
        <Text style={s.muted}>هذه مسودة للمراجعة؛ يُقدَّم الإقرار ويُسدَّد عبر بوابة الهيئة.</Text>
      </>)}
    </Screen>
  );
}

interface Nitaqat { ratePct: number; totalWorkers: number; nationalHeadcount: number; bandLabelAr: string | null; saudisNeededForNextBand: number | null; nearThreshold: boolean; thresholdsConfigured: boolean; recommendations: { code: string; messageAr: string }[] }
interface Gosi { employerTotal: number; employeeTotal: number; mismatches: { employeeId: string }[] }
interface Payroll { items: { id: string; period: string; status: "DRAFT" | "APPROVED" | "PAID"; paidAt: string | null }[] }

export function Hr({ client, onExpired }: ScreenProps) {
  const n = useApi<Nitaqat>(client, onExpired, "/v1/hr/nitaqat");
  const g = useApi<Gosi>(client, onExpired, "/v1/hr/gosi");
  const p = useApi<Payroll>(client, onExpired, "/v1/hr/payroll");
  const reload = () => { void n.reload(); void g.reload(); void p.reload(); };
  return (
    <Screen title="التأمينات ونطاقات والرواتب" loading={n.loading || g.loading} reload={reload} error={n.error ?? g.error}>
      {n.data && (
        <Card title="نطاقات">
          <View style={s.pair}>
            <Stat label="نسبة التوطين" value={`${n.data.ratePct}٪`} tone={n.data.nearThreshold ? "warn" : "ok"} />
            <Stat label="النطاق" value={n.data.bandLabelAr ?? (n.data.thresholdsConfigured ? "—" : "حدّد الحدود")} />
          </View>
          <Row label="إجمالي العمالة" value={String(n.data.totalWorkers)} />
          <Row label="السعوديون" value={String(n.data.nationalHeadcount)} />
          {n.data.saudisNeededForNextBand !== null && <Row label="المطلوب للنطاق التالي" value={`${n.data.saudisNeededForNextBand} سعودي`} />}
          {n.data.recommendations.map((r) => <Text key={r.code} style={s.text}>• {r.messageAr}</Text>)}
        </Card>
      )}
      {g.data && (
        <Card title="اشتراكات التأمينات الشهرية">
          <Row label="على صاحب العمل" value={sar(g.data.employerTotal)} />
          <Row label="على الموظفين" value={sar(g.data.employeeTotal)} />
          <Row label="الإجمالي" value={sar(g.data.employerTotal + g.data.employeeTotal)} bold />
          {g.data.mismatches.length > 0 && <Text style={s.error}>{g.data.mismatches.length} موظف أجره المسجّل في التأمينات لا يطابق الأجر الفعلي.</Text>}
        </Card>
      )}
      {p.data && (
        <Card title="مسيرات الرواتب (حماية الأجور)">
          {p.data.items.length === 0 && <Text style={s.muted}>لا توجد مسيرات بعد.</Text>}
          {p.data.items.slice(0, 6).map((r) => <Row key={r.id} label={r.period} value={r.status === "PAID" ? "مدفوع" : r.status === "APPROVED" ? "معتمد" : "مسودة"} tone={r.status === "PAID" ? "ok" : "warn"} />)}
        </Card>
      )}
      {p.error && !n.error && <ErrorBox message={p.error} />}
    </Screen>
  );
}

interface Licenses { rows: { id: string; name: string; labelAr: string; status: string; daysLeft: number; expiresAt: string; number: string | null }[]; expired: number; critical: number; warning: number }

export function Licenses({ client, onExpired }: ScreenProps) {
  const { data, error, loading, reload } = useApi<Licenses>(client, onExpired, "/v1/licenses");
  return (
    <Screen title="التراخيص والإقامات" {...{ loading, reload, error }}>
      {data && (<>
        <View style={s.pair}>
          <Stat label="منتهية" value={String(data.expired)} tone={data.expired ? "bad" : "ok"} />
          <Stat label="خلال 15 يوماً" value={String(data.critical)} tone={data.critical ? "bad" : "ok"} />
          <Stat label="خلال 30 يوماً" value={String(data.warning)} tone={data.warning ? "warn" : "ok"} />
        </View>
        {data.rows.length === 0 && <Text style={s.muted}>لا توجد تراخيص مسجلة. أضفها من لوحة التحكم.</Text>}
        {data.rows.map((r) => {
          const st = EXPIRY_AR[r.status] ?? { label: r.status, tone: "ok" as const };
          return (
            <Card key={r.id}>
              <Row label={r.name} value={st.label} tone={st.tone} bold />
              <Row label={r.labelAr + (r.number ? ` · ${r.number}` : "")} value={`${r.expiresAt.slice(0, 10)} (${daysLabel(r.daysLeft)})`} />
            </Card>
          );
        })}
      </>)}
    </Screen>
  );
}

interface Cashflow { openingBalance: number; balanceAt: string | null; weeks: { weekStart: string; inflow: number; outflow: number; closingBalance: number }[]; lowBalanceWeek: string | null; ageing: Record<string, number> }

const AGE_AR: Record<string, string> = { current: "غير مستحقة", d1_30: "1–30 يوماً", d31_60: "31–60 يوماً", d61_90: "61–90 يوماً", d90plus: "أكثر من 90 يوماً" };

export function Banking({ client, onExpired }: ScreenProps) {
  const { data, error, loading, reload } = useApi<Cashflow>(client, onExpired, "/v1/banking/cashflow");
  return (
    <Screen title="التدفق النقدي" {...{ loading, reload, error }}>
      {data && (<>
        <View style={s.pair}>
          <Stat label="الرصيد الافتتاحي" value={sar(data.openingBalance)} />
          <Stat label="ذمم مستحقة" value={sar(ageingTotal(data.ageing))} tone={(data.ageing.d90plus ?? 0) > 0 ? "warn" : "ok"} />
        </View>
        {data.lowBalanceWeek && <ErrorBox message={`الرصيد المتوقع يصبح سالباً في أسبوع ${data.lowBalanceWeek.slice(0, 10)}.`} />}
        <Card title="التوقع الأسبوعي">
          {data.weeks.map((w) => <Row key={w.weekStart} label={w.weekStart.slice(0, 10)} value={sar(w.closingBalance)} tone={w.closingBalance < 0 ? "bad" : undefined} />)}
        </Card>
        <Card title="أعمار الذمم">
          {Object.entries(data.ageing).map(([k, v]) => <Row key={k} label={AGE_AR[k] ?? k} value={sar(v)} tone={k === "d90plus" && v > 0 ? "bad" : undefined} />)}
        </Card>
        {!data.balanceAt && <Text style={s.muted}>ارفع كشف حساب من لوحة التحكم ليظهر الرصيد الفعلي.</Text>}
      </>)}
    </Screen>
  );
}
