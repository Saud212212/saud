import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, BackHandler, I18nManager, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ApiError, AutoComplyClient } from "./client";
import { errorAr } from "./logic";
import { tokenStore } from "./storage";
import { Home } from "./screens/Home";
import { InvoiceDetail, Invoices, NewInvoice } from "./screens/Invoices";
import { Banking, Hr, Licenses, Tax } from "./screens/Modules";
import { Addons, Assistant } from "./screens/More";
import { Button, GREEN, s, type Route, type ScreenProps } from "./ui";

/**
 * AutoComply mobile app: sign-in with two-factor, compliance overview, e-invoicing (issue, view,
 * share payment link), tax, HR (GOSI, Nitaqat, payroll), licenses, cash flow, assistant, add-ons.
 * تطبيق الجوال: الدخول مع التحقق الثنائي، ونظرة الامتثال، والفوترة، وكل الوحدات، والمساعد.
 */
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

const EXTRA = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; brandName?: string };
const API_URL = String(EXTRA.apiUrl ?? "https://api.autocomply.sa");
/** White-label builds set extra.brandName in app.json. / اسم الجهة في نسخ العلامة البيضاء. */
const BRAND = String(EXTRA.brandName ?? "AutoComply");

export function App() {
  const client = useMemo(() => new AutoComplyClient(API_URL, tokenStore, (url, init) => fetch(url, init)), []);
  const [state, setState] = useState<"loading" | "out" | "in">("loading");
  useEffect(() => { client.isSignedIn().then((x) => setState(x ? "in" : "out")); }, [client]);
  const signOut = useCallback(async () => { await client.logout(); setState("out"); }, [client]);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SafeAreaView style={{ flex: 1, backgroundColor: "#f8fafc" }}>
        {state === "loading" ? <ActivityIndicator style={{ flex: 1 }} color={GREEN} />
          : state === "out" ? <Login client={client} onDone={() => setState("in")} />
          : <Main client={client} onSignOut={signOut} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Login({ client, onDone }: { client: AutoComplyClient; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) {
      const c = e instanceof ApiError ? e.code : null;
      if (c === "MFA_TOKEN_INVALID") { setMfaToken(null); setCode(""); }
      setError(c ? errorAr(c) : "تعذّر الاتصال بالخادم");
    } finally { setBusy(false); }
  };
  const submitPassword = () => run(async () => {
    const r = await client.login(email.trim(), password);
    if (r) setMfaToken(r.mfaToken); else onDone();
  });
  const submitCode = () => run(async () => { await client.verifyMfa(mfaToken!, code); onDone(); });
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Text style={{ fontSize: 32, fontWeight: "800", color: GREEN, textAlign: "right" }}>{BRAND}</Text>
      <Text style={s.muted}>لا غرامات. لا تأخير. امتثال تلقائي.</Text>
      {!mfaToken ? (<>
        <TextInput style={s.input} placeholder="البريد الإلكتروني" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} textContentType="username" autoComplete="email" />
        <TextInput style={s.input} placeholder="كلمة المرور" secureTextEntry value={password} onChangeText={setPassword} textContentType="password" autoComplete="password" />
        {error && <Text style={s.error}>{error}</Text>}
        <Button label={busy ? "جارٍ الدخول…" : "دخول"} onPress={submitPassword} disabled={busy || !email || !password} />
      </>) : (<>
        <Text style={s.text}>أدخل الرمز من تطبيق المصادقة، أو أحد رموز الاسترداد.</Text>
        <TextInput style={[s.input, { letterSpacing: 4, textAlign: "center" }]} placeholder="000000" value={code} onChangeText={setCode} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={20} autoFocus />
        {error && <Text style={s.error}>{error}</Text>}
        <Button label={busy ? "جارٍ التحقق…" : "تحقق"} onPress={submitCode} disabled={busy || code.trim().length < 6} />
        <Pressable onPress={() => { setMfaToken(null); setCode(""); setError(null); }}><Text style={s.link}>رجوع</Text></Pressable>
      </>)}
    </ScrollView>
  );
}

const TABS: { name: "home" | "invoices" | "assistant" | "more"; label: string }[] = [
  { name: "home", label: "الرئيسية" }, { name: "invoices", label: "الفواتير" }, { name: "assistant", label: "المساعد" }, { name: "more", label: "المزيد" },
];
const TAB_OF: Record<Route["name"], (typeof TABS)[number]["name"]> = {
  home: "home", invoices: "invoices", invoice: "invoices", newInvoice: "invoices", assistant: "assistant",
  tax: "more", hr: "more", licenses: "more", banking: "more", addons: "more", more: "more",
};

/** Screen stack with bottom tabs; Android back pops the stack. / مكدس الشاشات مع تبويبات سفلية. */
function Main({ client, onSignOut }: { client: AutoComplyClient; onSignOut: () => void }) {
  const [stack, setStack] = useState<Route[]>([{ name: "home" }]);
  const route = stack[stack.length - 1]!;
  const navigate = useCallback((r: Route) => setStack((st) => (r.name === "invoice" && st[st.length - 1]?.name === "newInvoice" ? [...st.slice(0, -1), r] : [...st, r])), []);
  const back = useCallback(() => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)), []);
  useEffect(() => {
    if (Platform.OS === "web") return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stack.length <= 1) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, [back, stack.length]);
  const p: ScreenProps = { client, onExpired: onSignOut, navigate };
  return (
    <View style={{ flex: 1 }}>
      {stack.length > 1 && (
        <Pressable onPress={back} style={{ paddingHorizontal: 16, paddingTop: 10 }} accessibilityRole="button" accessibilityLabel="رجوع"><Text style={s.link}>→ رجوع</Text></Pressable>
      )}
      <View style={{ flex: 1 }}>
        {route.name === "home" && <Home {...p} />}
        {route.name === "invoices" && <Invoices {...p} />}
        {route.name === "invoice" && <InvoiceDetail {...p} id={route.id} key={route.id} />}
        {route.name === "newInvoice" && <NewInvoice {...p} />}
        {route.name === "tax" && <Tax {...p} />}
        {route.name === "hr" && <Hr {...p} />}
        {route.name === "licenses" && <Licenses {...p} />}
        {route.name === "banking" && <Banking {...p} />}
        {route.name === "assistant" && <Assistant {...p} />}
        {route.name === "addons" && <Addons {...p} />}
        {route.name === "more" && <MoreMenu navigate={navigate} onSignOut={onSignOut} />}
      </View>
      <View style={{ flexDirection: "row", borderTopWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff" }}>
        {TABS.map((t) => {
          const active = TAB_OF[route.name] === t.name;
          return (
            <Pressable key={t.name} style={{ flex: 1, paddingVertical: 12, alignItems: "center" }} onPress={() => setStack([{ name: t.name }])}
              accessibilityRole="tab" accessibilityState={{ selected: active }}>
              <Text style={{ color: active ? GREEN : "#475569", fontWeight: active ? "700" : "400" }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function MoreMenu({ navigate, onSignOut }: { navigate: (r: Route) => void; onSignOut: () => void }) {
  const items: { r: Route; label: string }[] = [
    { r: { name: "tax" }, label: "الضريبة والزكاة" }, { r: { name: "hr" }, label: "التأمينات ونطاقات والرواتب" },
    { r: { name: "licenses" }, label: "التراخيص والإقامات" }, { r: { name: "banking" }, label: "التدفق النقدي" },
    { r: { name: "addons" }, label: "الخدمات الإضافية" },
  ];
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.h1}>المزيد</Text>
      {items.map((i) => (
        <Pressable key={i.label} style={s.card} onPress={() => navigate(i.r)} accessibilityRole="button"><Text style={[s.text, s.bold]}>{i.label}</Text></Pressable>
      ))}
      <Button label="تسجيل الخروج" secondary onPress={onSignOut} />
    </ScrollView>
  );
}
