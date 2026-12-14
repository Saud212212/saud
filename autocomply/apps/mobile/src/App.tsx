import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, I18nManager, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError, AutoComplyClient, sar, SessionExpiredError, type TokenStore } from "./client";

/**
 * AutoComply mobile app (MVP): sign in, compliance overview with alerts, invoices, assistant.
 * تطبيق الجوال: الدخول، نظرة الامتثال والتنبيهات، الفواتير، المساعد الذكي.
 */
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

const secureStore: TokenStore = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
  remove: (k) => SecureStore.deleteItemAsync(k),
};
const API_URL = String((Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? "https://api.autocomply.sa");
const GREEN = "#065f46";

interface Overview {
  health: { score: number; findings: { code: string; points: number; labelAr: string }[] };
  alerts: { code: string; severity: "HIGH" | "MEDIUM" | "LOW"; titleAr: string; daysLeft: number | null }[];
  vat: { dueDate: string; netVatDue: number };
  nitaqat: { ratePct: number };
  employees: number;
}
interface Invoice { id: string; number: string; status: string; totalInclVat: number; customerName: string | null; issuedAt: string }
interface ChatMsg { role: "user" | "assistant"; content: string }

const STATUS_AR: Record<string, string> = { REPORTED: "مُبلَّغ", CLEARED: "مُعتمد", SIGNED: "موقّع", PENDING_RETRY: "بانتظار الإرسال", REJECTED: "مرفوض" };
const ERR_AR: Record<string, string> = { INVALID_CREDENTIALS: "البريد أو كلمة المرور غير صحيحة", ENTITLEMENT_FEATURE: "غير متاح في خطتك", RATE_LIMITED: "محاولات كثيرة" };

export function App() {
  const client = useMemo(() => new AutoComplyClient(API_URL, secureStore, fetch as never), []);
  const [state, setState] = useState<"loading" | "out" | "in">("loading");
  useEffect(() => { client.isSignedIn().then((s) => setState(s ? "in" : "out")); }, [client]);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={s.root}>
        {state === "loading" ? <ActivityIndicator style={{ flex: 1 }} color={GREEN} />
          : state === "out" ? <Login client={client} onDone={() => setState("in")} />
          : <Main client={client} onSignOut={async () => { await client.logout(); setState("out"); }} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Login({ client, onDone }: { client: AutoComplyClient; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError(null);
    try { await client.login(email.trim(), password); onDone(); }
    catch (e) { setError(e instanceof ApiError ? ERR_AR[e.code] ?? "تعذّر تسجيل الدخول" : "تعذّر الاتصال بالخادم"); }
    finally { setBusy(false); }
  };
  return (
    <View style={s.login}>
      <Text style={s.brand}>AutoComply</Text>
      <Text style={s.muted}>لا غرامات. لا تأخير. امتثال تلقائي.</Text>
      <TextInput style={s.input} placeholder="البريد الإلكتروني" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} textContentType="username" />
      <TextInput style={s.input} placeholder="كلمة المرور" secureTextEntry value={password} onChangeText={setPassword} textContentType="password" />
      {error && <Text style={s.error}>{error}</Text>}
      <Pressable style={[s.button, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}><Text style={s.buttonText}>{busy ? "جارٍ الدخول…" : "دخول"}</Text></Pressable>
    </View>
  );
}

type Tab = "home" | "invoices" | "assistant";

function Main({ client, onSignOut }: { client: AutoComplyClient; onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>("home");
  const guard = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try { return await fn(); } catch (e) { if (e instanceof SessionExpiredError) onSignOut(); return null; }
  }, [onSignOut]);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        {tab === "home" && <Home client={client} guard={guard} />}
        {tab === "invoices" && <Invoices client={client} guard={guard} />}
        {tab === "assistant" && <Assistant client={client} guard={guard} />}
      </View>
      <View style={s.tabs}>
        {([["home", "الرئيسية"], ["invoices", "الفواتير"], ["assistant", "المساعد"]] as const).map(([k, l]) => (
          <Pressable key={k} style={s.tab} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
            <Text style={[s.tabText, tab === k && { color: GREEN, fontWeight: "700" }]}>{l}</Text>
          </Pressable>
        ))}
        <Pressable style={s.tab} onPress={onSignOut}><Text style={s.tabText}>خروج</Text></Pressable>
      </View>
    </View>
  );
}

type Guard = <T>(fn: () => Promise<T>) => Promise<T | null>;

function Home({ client, guard }: { client: AutoComplyClient; guard: Guard }) {
  const [o, setO] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); setO(await guard(() => client.request<Overview>("/v1/compliance/overview"))); setLoading(false); }, [client, guard]);
  useEffect(() => { void load(); }, [load]);
  const color = !o ? GREEN : o.health.score >= 80 ? GREEN : o.health.score >= 50 ? "#b45309" : "#be123c";
  return (
    <ScrollView contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <Text style={s.h1}>صحة الامتثال</Text>
      {o && (<>
        <View style={s.card}>
          <Text style={[s.score, { color }]}>{o.health.score}<Text style={s.muted}> / 100</Text></Text>
          {o.health.findings.map((f) => <Text key={f.code} style={s.finding}>• {f.labelAr} (-{f.points})</Text>)}
        </View>
        <View style={s.row}>
          <View style={[s.card, s.half]}><Text style={s.muted}>ضريبة الفترة</Text><Text style={s.stat}>{sar(o.vat.netVatDue)}</Text></View>
          <View style={[s.card, s.half]}><Text style={s.muted}>نسبة التوطين</Text><Text style={s.stat}>{o.nitaqat.ratePct}٪</Text></View>
        </View>
        <Text style={s.h2}>التنبيهات ({o.alerts.length})</Text>
        {o.alerts.map((a, i) => (
          <View key={`${a.code}-${i}`} style={[s.alert, a.severity === "HIGH" ? s.high : a.severity === "MEDIUM" ? s.medium : s.low]}>
            <Text style={s.alertText}>{a.titleAr}</Text>
            {a.daysLeft !== null && <Text style={s.days}>{a.daysLeft < 0 ? `متأخر ${-a.daysLeft} يوم` : `${a.daysLeft} يوم`}</Text>}
          </View>
        ))}
      </>)}
    </ScrollView>
  );
}

function Invoices({ client, guard }: { client: AutoComplyClient; guard: Guard }) {
  const [items, setItems] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); setItems((await guard(() => client.request<{ items: Invoice[] }>("/v1/invoices?limit=50")))?.items ?? []); setLoading(false); }, [client, guard]);
  useEffect(() => { void load(); }, [load]);
  return (
    <FlatList contentContainerStyle={s.page} data={items} keyExtractor={(i) => i.id} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      ListHeaderComponent={<Text style={s.h1}>الفواتير</Text>}
      ListEmptyComponent={loading ? undefined : <Text style={s.muted}>لا توجد فواتير بعد.</Text>}
      renderItem={({ item }) => (
        <View style={s.card}>
          <View style={s.between}><Text style={s.bold}>{item.number}</Text><Text style={item.status === "REJECTED" ? s.bad : s.good}>{STATUS_AR[item.status] ?? item.status}</Text></View>
          <View style={s.between}><Text style={s.muted}>{item.customerName ?? "عميل نقدي"} · {item.issuedAt.slice(0, 10)}</Text><Text style={s.bold}>{sar(item.totalInclVat)}</Text></View>
        </View>
      )} />
  );
}

function Assistant({ client, guard }: { client: AutoComplyClient; guard: Guard }) {
  const [msgs, setMsgs] = useState<(ChatMsg & { sources?: { title: string; url: string }[] })[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    const question = q.trim();
    if (question.length < 2) return;
    setBusy(true); setQ("");
    const r = await guard(() => client.request<{ answer: string; sources: { title: string; url: string }[] }>("/v1/ai/chat", { method: "POST", body: { question, history: msgs.slice(-6).map(({ role, content }) => ({ role, content })) } }));
    setMsgs((m) => [...m, { role: "user", content: question }, { role: "assistant", content: r?.answer ?? "تعذّر الحصول على إجابة.", ...(r ? { sources: r.sources } : {}) }]);
    setBusy(false);
  };
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.page}>
        <Text style={s.h1}>المساعد الذكي</Text>
        {msgs.map((m, i) => (
          <View key={i} style={[s.bubble, m.role === "user" ? s.userBubble : s.botBubble]}>
            <Text style={s.bubbleText}>{m.content}</Text>
            {m.sources?.map((src) => <Text key={src.url + src.title} style={s.link} onPress={() => Linking.openURL(src.url)}>{src.title}</Text>)}
          </View>
        ))}
        {busy && <ActivityIndicator color={GREEN} />}
      </ScrollView>
      <View style={s.composer}>
        <TextInput style={[s.input, { flex: 1, marginBottom: 0 }]} placeholder="اكتب سؤالك…" value={q} onChangeText={setQ} maxLength={1000} onSubmitEditing={ask} />
        <Pressable style={[s.button, { marginTop: 0, paddingHorizontal: 18 }]} onPress={ask} disabled={busy}><Text style={s.buttonText}>إرسال</Text></Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f8fafc" },
  login: { flex: 1, justifyContent: "center", padding: 24 },
  brand: { fontSize: 32, fontWeight: "800", color: GREEN, textAlign: "right" },
  muted: { color: "#64748b", textAlign: "right", writingDirection: "rtl" },
  input: { backgroundColor: "#fff", borderColor: "#cbd5e1", borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 12, textAlign: "right" },
  button: { backgroundColor: GREEN, borderRadius: 10, padding: 14, marginTop: 16, alignItems: "center" },
  buttonText: { color: "#fff", fontWeight: "700" },
  error: { color: "#be123c", marginTop: 10, textAlign: "right" },
  page: { padding: 16, gap: 10 },
  h1: { fontSize: 22, fontWeight: "800", textAlign: "right", marginBottom: 4 },
  h2: { fontSize: 16, fontWeight: "700", textAlign: "right", marginTop: 8 },
  card: { backgroundColor: "#fff", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "#e2e8f0" },
  score: { fontSize: 44, fontWeight: "800", textAlign: "right" },
  finding: { color: "#92400e", textAlign: "right", marginTop: 4 },
  row: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
  stat: { fontSize: 20, fontWeight: "700", textAlign: "right", marginTop: 4 },
  alert: { borderRadius: 12, padding: 12, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", gap: 8 },
  high: { backgroundColor: "#fff1f2", borderColor: "#fecdd3" },
  medium: { backgroundColor: "#fffbeb", borderColor: "#fde68a" },
  low: { backgroundColor: "#f8fafc", borderColor: "#e2e8f0" },
  alertText: { flex: 1, textAlign: "right", writingDirection: "rtl" },
  days: { fontWeight: "700" },
  between: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  bold: { fontWeight: "700" },
  good: { color: "#047857" },
  bad: { color: "#be123c" },
  tabs: { flexDirection: "row", borderTopWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff" },
  tab: { flex: 1, paddingVertical: 12, alignItems: "center" },
  tabText: { color: "#475569" },
  bubble: { borderRadius: 14, padding: 12, maxWidth: "88%" },
  userBubble: { backgroundColor: "#ecfdf5", alignSelf: "flex-start" },
  botBubble: { backgroundColor: "#f1f5f9", alignSelf: "flex-end" },
  bubbleText: { textAlign: "right", writingDirection: "rtl", lineHeight: 22 },
  link: { color: GREEN, textDecorationLine: "underline", marginTop: 6, textAlign: "right" },
  composer: { flexDirection: "row", gap: 8, padding: 12, borderTopWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff", alignItems: "center" },
});
