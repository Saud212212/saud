import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from "react-native";
import { sar, SessionExpiredError } from "../client";
import { Card, ErrorBox, GREEN, Row, s, TONE, useApi, type ScreenProps } from "../ui";

interface ChatMsg { role: "user" | "assistant"; content: string; sources?: { title: string; url: string }[] }

/** Compliance assistant with cited sources. / المساعد الذكي مع المصادر. */
export function Assistant({ client, onExpired }: ScreenProps) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    const question = q.trim();
    if (question.length < 2 || busy) return;
    setBusy(true); setQ("");
    let reply: ChatMsg;
    try {
      const r = await client.request<{ answer: string; sources: { title: string; url: string }[] }>("/v1/ai/chat", { method: "POST", body: { question, history: msgs.slice(-6).map(({ role, content }) => ({ role, content })) } });
      reply = { role: "assistant", content: r.answer, sources: r.sources };
    } catch (e) {
      if (e instanceof SessionExpiredError) { onExpired(); return; }
      reply = { role: "assistant", content: "تعذّر الحصول على إجابة الآن." };
    } finally { setBusy(false); }
    setMsgs((m) => [...m, { role: "user", content: question }, reply]);
  };
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.page}>
        <Text style={s.h1}>المساعد الذكي</Text>
        {msgs.length === 0 && <Text style={s.muted}>مثال: متى موعد إقرار الضريبة؟ كم أحتاج سعودياً للنطاق الأخضر؟</Text>}
        {msgs.map((m, i) => (
          <View key={i} style={[s.card, { maxWidth: "90%" }, m.role === "user" ? { alignSelf: "flex-start", backgroundColor: "#ecfdf5" } : { alignSelf: "flex-end" }]}>
            <Text style={s.text}>{m.content}</Text>
            {m.sources?.map((src) => <Text key={src.url + src.title} style={s.link} onPress={() => Linking.openURL(src.url)}>{src.title}</Text>)}
          </View>
        ))}
        {busy && <ActivityIndicator color={GREEN} />}
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8, padding: 12, borderTopWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff" }}>
        <TextInput style={[s.input, { flex: 1 }]} placeholder="اكتب سؤالك…" value={q} onChangeText={setQ} maxLength={1000} onSubmitEditing={ask} returnKeyType="send" />
        <Pressable style={[s.button, { marginTop: 0, paddingHorizontal: 18 }]} onPress={ask} disabled={busy} accessibilityRole="button"><Text style={s.buttonText}>إرسال</Text></Pressable>
      </View>
    </View>
  );
}

interface AddonOrder { id: string; sku: string; product: string; quantity: number; amount: number; status: string; opsNote: string | null; createdAt: string }
const ADDON_STATUS: Record<string, [string, keyof typeof TONE | undefined]> = {
  PENDING: ["بانتظار الدفع", undefined], PAID: ["قيد التجهيز", "warn"], SCHEDULED: ["تمت الجدولة", "ok"], FULFILLED: ["مكتمل", "ok"], CANCELED: ["ملغى", "bad"],
};

/** Add-on orders (consulting, reports, courses); ordering itself happens on the web. / طلبات الخدمات الإضافية. */
export function Addons({ client, onExpired }: ScreenProps) {
  const { data, error, loading, reload } = useApi<{ items: AddonOrder[] }>(client, onExpired, "/v1/addons/orders");
  const catalog = useApi<{ sku: string; nameAr: string }[]>(client, onExpired, "/v1/addons/catalog");
  const names = new Map((catalog.data ?? []).map((c) => [c.sku, c.nameAr]));
  return (
    <ScrollView contentContainerStyle={s.page} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
      <Text style={s.h1}>الخدمات الإضافية</Text>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data?.items.length === 0 && <Text style={s.muted}>لا توجد طلبات. اطلب استشارة أو تقريراً أو دورة من لوحة التحكم.</Text>}
      {data?.items.map((o) => {
        const [label, tone] = ADDON_STATUS[o.status] ?? [o.status, undefined];
        return (
          <Card key={o.id}>
            <Row label={names.get(o.sku) ?? o.sku} value={label} {...(tone ? { tone } : {})} bold />
            <Row label={`${o.createdAt.slice(0, 10)} · الكمية ${o.quantity}`} value={sar(o.amount)} />
            {o.opsNote && <Text style={s.text}>{o.opsNote}</Text>}
          </Card>
        );
      })}
    </ScrollView>
  );
}
