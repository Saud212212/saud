import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { ApiError, SessionExpiredError, type AutoComplyClient } from "./client";
import { errorAr } from "./logic";

/**
 * Shared UI pieces and the data-loading hook for every screen.
 * عناصر الواجهة المشتركة ودالة تحميل البيانات لكل الشاشات.
 */
export const GREEN = "#065f46";

export interface ScreenProps { client: AutoComplyClient; onExpired: () => void; navigate: (r: Route) => void }
export type Route =
  | { name: "home" } | { name: "invoices" } | { name: "invoice"; id: string } | { name: "newInvoice" }
  | { name: "tax" } | { name: "hr" } | { name: "licenses" } | { name: "banking" } | { name: "assistant" }
  | { name: "addons" } | { name: "more" };

/**
 * Load data from the API; a lapsed session signs out, other errors become Arabic text.
 * تحميل البيانات؛ انتهاء الجلسة يعيد لشاشة الدخول، والأخطاء الأخرى تُعرض بالعربية.
 */
export function useApi<T>(client: AutoComplyClient, onExpired: () => void, path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await client.request<T>(path));
      setError(null);
    } catch (e) {
      if (e instanceof SessionExpiredError) return onExpired();
      setError(e instanceof ApiError ? errorAr(e.code) : "تعذّر الاتصال بالخادم");
    } finally {
      setLoading(false);
    }
  }, [client, onExpired, path]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, loading, reload: load };
}

export function Card({ title, children, style }: { title?: string; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.card, style]}>
      {title && <Text style={s.cardTitle}>{title}</Text>}
      {children}
    </View>
  );
}

/** Shrink long amounts to one line on phones; the web has no auto-shrink, so it wraps there. */
const FIT = Platform.OS === "web" ? {} : { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 };

export function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" | "warn" | "ok" }) {
  return (
    <View style={[s.card, { flex: 1 }]}>
      <Text style={s.muted}>{label}</Text>
      <Text style={[s.stat, tone && { color: TONE[tone] }]} {...FIT}>{value}</Text>
    </View>
  );
}

export function Row({ label, value, tone, bold }: { label: string; value: string; tone?: "bad" | "warn" | "ok"; bold?: boolean }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, bold && s.bold]}>{label}</Text>
      <Text style={[s.rowValue, bold && s.bold, tone && { color: TONE[tone] }]}>{value}</Text>
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={[s.card, { borderColor: "#fecdd3", backgroundColor: "#fff1f2" }]}>
      <Text style={[s.text, { color: "#9f1239" }]}>{message}</Text>
      {onRetry && <Pressable onPress={onRetry} accessibilityRole="button"><Text style={s.link}>إعادة المحاولة</Text></Pressable>}
    </View>
  );
}

export function Loading() { return <ActivityIndicator style={{ marginTop: 24 }} color={GREEN} />; }

export function Button({ label, onPress, disabled, secondary }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
      style={[s.button, secondary && s.buttonSecondary, disabled && { opacity: 0.5 }]}>
      <Text style={[s.buttonText, secondary && { color: GREEN }]}>{label}</Text>
    </Pressable>
  );
}

export const TONE = { bad: "#be123c", warn: "#b45309", ok: "#047857" } as const;

export const s = StyleSheet.create({
  page: { padding: 16, gap: 10, paddingBottom: 32 },
  h1: { fontSize: 22, fontWeight: "800", textAlign: "right", marginBottom: 4, color: "#0f172a" },
  h2: { fontSize: 16, fontWeight: "700", textAlign: "right", marginTop: 8, color: "#0f172a" },
  text: { textAlign: "right", writingDirection: "rtl", color: "#0f172a", lineHeight: 22 },
  muted: { color: "#64748b", textAlign: "right", writingDirection: "rtl" },
  bold: { fontWeight: "700" },
  card: { backgroundColor: "#fff", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "#e2e8f0", gap: 6 },
  cardTitle: { fontSize: 13, fontWeight: "700", color: "#64748b", textAlign: "right" },
  stat: { fontSize: 20, fontWeight: "700", textAlign: "right", marginTop: 4, color: "#0f172a" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 4 },
  rowLabel: { flex: 1, textAlign: "right", writingDirection: "rtl", color: "#334155" },
  rowValue: { color: "#0f172a" },
  pair: { flexDirection: "row", gap: 10, minWidth: 0 },
  input: { backgroundColor: "#fff", borderColor: "#cbd5e1", borderWidth: 1, borderRadius: 10, padding: 12, textAlign: "right" },
  button: { backgroundColor: GREEN, borderRadius: 10, padding: 14, alignItems: "center", marginTop: 6 },
  buttonSecondary: { backgroundColor: "#ecfdf5", borderWidth: 1, borderColor: "#a7f3d0" },
  buttonText: { color: "#fff", fontWeight: "700" },
  link: { color: GREEN, fontWeight: "600", textAlign: "right", marginTop: 6 },
  error: { color: "#be123c", textAlign: "right" },
  tile: { flexBasis: "47%", flexGrow: 1, backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#e2e8f0", padding: 16, gap: 4 },
  tileTitle: { fontWeight: "700", textAlign: "right", color: "#0f172a" },
});
