import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { sar } from "../client";
import { daysLabel } from "../logic";
import { Card, ErrorBox, GREEN, s, Stat, TONE, useApi, type Route, type ScreenProps } from "../ui";

interface Overview {
  health: { score: number; findings: { code: string; points: number; labelAr: string }[] };
  alerts: { code: string; severity: "HIGH" | "MEDIUM" | "LOW"; titleAr: string; daysLeft: number | null }[];
  vat: { dueDate: string; netVatDue: number };
  nitaqat: { ratePct: number; band: string | null };
  employees: number;
}

const MODULES: { route: Route; title: string; sub: string }[] = [
  { route: { name: "invoices" }, title: "الفوترة الإلكترونية", sub: "إصدار ومتابعة الفواتير" },
  { route: { name: "tax" }, title: "الضريبة والزكاة", sub: "مسودة الإقرار والمواعيد" },
  { route: { name: "hr" }, title: "التأمينات ونطاقات", sub: "التوطين والاشتراكات والرواتب" },
  { route: { name: "licenses" }, title: "التراخيص والإقامات", sub: "تواريخ الانتهاء" },
  { route: { name: "banking" }, title: "التدفق النقدي", sub: "الذمم والتوقعات" },
  { route: { name: "assistant" }, title: "المساعد الذكي", sub: "اسأل عن الامتثال" },
];

/** Compliance health, alerts and module shortcuts. / صحة الامتثال والتنبيهات والوحدات. */
export function Home({ client, onExpired, navigate }: ScreenProps) {
  const { data: o, error, loading, reload } = useApi<Overview>(client, onExpired, "/v1/compliance/overview");
  const tone = !o ? "ok" : o.health.score >= 80 ? "ok" : o.health.score >= 50 ? "warn" : "bad";
  return (
    <ScrollView contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
      <Text style={s.h1}>صحة الامتثال</Text>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {o && (<>
        <Card>
          <Text style={{ fontSize: 44, fontWeight: "800", textAlign: "right", color: TONE[tone] }}>{o.health.score}<Text style={s.muted}> / 100</Text></Text>
          {o.health.findings.map((f) => <Text key={f.code} style={[s.text, { color: "#92400e" }]}>• {f.labelAr} (−{f.points})</Text>)}
        </Card>
        <View style={s.pair}>
          <Stat label="ضريبة الفترة الحالية" value={sar(o.vat.netVatDue)} />
          <Stat label="نسبة التوطين" value={`${o.nitaqat.ratePct}٪`} />
        </View>
        <Text style={s.h2}>التنبيهات ({o.alerts.length})</Text>
        {o.alerts.length === 0 && <Text style={s.muted}>لا توجد تنبيهات. 👍</Text>}
        {o.alerts.map((a, i) => (
          <View key={`${a.code}-${i}`} style={[s.card, { flexDirection: "row", justifyContent: "space-between" },
            a.severity === "HIGH" ? { backgroundColor: "#fff1f2", borderColor: "#fecdd3" } : a.severity === "MEDIUM" ? { backgroundColor: "#fffbeb", borderColor: "#fde68a" } : null]}>
            <Text style={[s.text, { flex: 1 }]}>{a.titleAr}</Text>
            {a.daysLeft !== null && <Text style={s.bold}>{daysLabel(a.daysLeft)}</Text>}
          </View>
        ))}
      </>)}
      <Text style={s.h2}>الوحدات</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {MODULES.map((m) => (
          <Pressable key={m.title} style={s.tile} onPress={() => navigate(m.route)} accessibilityRole="button">
            <Text style={[s.tileTitle, { color: GREEN }]}>{m.title}</Text>
            <Text style={s.muted}>{m.sub}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
