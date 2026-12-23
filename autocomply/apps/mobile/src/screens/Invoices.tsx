import { useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, Share, Text, TextInput, View } from "react-native";
import { ApiError, sar, SessionExpiredError } from "../client";
import { buildSimplifiedInvoice, errorAr, INVOICE_STATUS_AR, LINE_ERROR_AR, type DraftLine } from "../logic";
import { Button, Card, ErrorBox, Loading, Row, s, TONE, useApi, type ScreenProps } from "../ui";

interface Invoice { id: string; number: string; status: string; kind: string; profile: string; totalExclVat: number; totalVat: number; totalInclVat: number; amountPaid: number; customerName: string | null; issuedAt: string }

/** Issued invoices, newest first. / الفواتير الصادرة. */
export function Invoices({ client, onExpired, navigate }: ScreenProps) {
  const { data, error, loading, reload } = useApi<{ items: Invoice[] }>(client, onExpired, "/v1/invoices?limit=50");
  return (
    <FlatList contentContainerStyle={s.page} data={data?.items ?? []} keyExtractor={(i) => i.id}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}
      ListHeaderComponent={<View style={{ gap: 10 }}>
        <Text style={s.h1}>الفواتير</Text>
        <Button label="+ فاتورة مبسطة جديدة" onPress={() => navigate({ name: "newInvoice" })} />
        {error && <ErrorBox message={error} onRetry={reload} />}
      </View>}
      ListEmptyComponent={loading || error ? undefined : <Text style={s.muted}>لا توجد فواتير بعد.</Text>}
      renderItem={({ item }) => (
        <Pressable style={s.card} onPress={() => navigate({ name: "invoice", id: item.id })} accessibilityRole="button">
          <View style={s.row}><Text style={s.bold}>{item.number}</Text><Text style={{ color: item.status === "REJECTED" ? TONE.bad : item.status === "PENDING_RETRY" ? TONE.warn : TONE.ok }}>{INVOICE_STATUS_AR[item.status] ?? item.status}</Text></View>
          <View style={s.row}><Text style={s.muted}>{item.customerName ?? "عميل نقدي"} · {item.issuedAt.slice(0, 10)}</Text><Text style={s.bold}>{sar(item.totalInclVat)}</Text></View>
        </Pressable>
      )} />
  );
}

/** One invoice: totals, payment status, and a payment link to share. / تفاصيل الفاتورة ورابط الدفع. */
export function InvoiceDetail({ client, onExpired, id }: ScreenProps & { id: string }) {
  const { data: inv, error, loading } = useApi<Invoice>(client, onExpired, `/v1/invoices/${id}`);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shareLink = async () => {
    setBusy(true); setLinkError(null);
    try {
      const r = await client.request<{ url: string; amount: number }>(`/v1/invoices/${id}/payment-link`, { method: "POST", body: {} });
      await Share.share({ message: `رابط سداد الفاتورة ${inv?.number ?? ""} بمبلغ ${sar(r.amount)}:\n${r.url}` });
    } catch (e) {
      if (e instanceof SessionExpiredError) return onExpired();
      setLinkError(e instanceof ApiError ? errorAr(e.code) : "تعذّر إنشاء رابط الدفع");
    } finally { setBusy(false); }
  };
  if (loading) return <Loading />;
  if (error || !inv) return <View style={s.page}><ErrorBox message={error ?? "غير موجودة"} /></View>;
  const outstanding = inv.totalInclVat - inv.amountPaid;
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text style={s.h1}>{inv.number}</Text>
      <Card>
        <Row label="الحالة" value={INVOICE_STATUS_AR[inv.status] ?? inv.status} tone={inv.status === "REJECTED" ? "bad" : "ok"} />
        <Row label="النوع" value={inv.profile === "standard" ? "فاتورة ضريبية" : "فاتورة مبسطة"} />
        <Row label="العميل" value={inv.customerName ?? "عميل نقدي"} />
        <Row label="التاريخ" value={inv.issuedAt.slice(0, 10)} />
      </Card>
      <Card>
        <Row label="قبل الضريبة" value={sar(inv.totalExclVat)} />
        <Row label="ضريبة القيمة المضافة" value={sar(inv.totalVat)} />
        <Row label="الإجمالي" value={sar(inv.totalInclVat)} bold />
        <Row label="المدفوع" value={sar(inv.amountPaid)} />
        <Row label="المتبقي" value={sar(outstanding)} tone={outstanding > 0 ? "warn" : "ok"} bold />
      </Card>
      {inv.kind === "invoice" && outstanding > 0 && inv.status !== "REJECTED" && (
        <Button label={busy ? "جارٍ الإنشاء…" : "مشاركة رابط الدفع"} onPress={shareLink} disabled={busy} />
      )}
      {linkError && <Text style={s.error}>{linkError}</Text>}
    </ScrollView>
  );
}

const emptyLine = (): DraftLine => ({ name: "", quantity: "1", unitPrice: "" });

/**
 * Issue a simplified (B2C) invoice from the phone: signed, QR-stamped and reported by the server.
 * إصدار فاتورة مبسطة من الجوال؛ الخادم يوقّعها ويبلغ الهيئة.
 */
export function NewInvoice({ client, onExpired, navigate }: ScreenProps) {
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const built = buildSimplifiedInvoice(lines);
  const errs = new Map(built.ok ? [] : built.errors.map((e) => [e.index, e.error]));
  const set = (i: number, k: keyof DraftLine, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const submit = async () => {
    if (!built.ok) return;
    setBusy(true); setError(null);
    try {
      const inv = await client.request<{ id: string }>("/v1/invoices", { method: "POST", body: built.payload });
      navigate({ name: "invoice", id: inv.id });
    } catch (e) {
      if (e instanceof SessionExpiredError) return onExpired();
      setError(e instanceof ApiError ? errorAr(e.code) : "تعذّر إصدار الفاتورة");
    } finally { setBusy(false); }
  };
  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>فاتورة مبسطة جديدة</Text>
      {lines.map((l, i) => (
        <Card key={i} title={`البند ${i + 1}`}>
          <TextInput style={s.input} placeholder="المنتج أو الخدمة" value={l.name} onChangeText={(v) => set(i, "name", v)} maxLength={300} />
          <View style={s.pair}>
            <TextInput style={[s.input, { flex: 1, minWidth: 0 }]} placeholder="الكمية" keyboardType="decimal-pad" value={l.quantity} onChangeText={(v) => set(i, "quantity", v)} />
            <TextInput style={[s.input, { flex: 2, minWidth: 0 }]} placeholder="سعر الوحدة" keyboardType="decimal-pad" value={l.unitPrice} onChangeText={(v) => set(i, "unitPrice", v)} />
          </View>
          {errs.has(i) && (l.name || l.unitPrice) ? <Text style={s.error}>{LINE_ERROR_AR[errs.get(i)!]}</Text> : null}
          {lines.length > 1 && <Pressable onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Text style={[s.link, { color: TONE.bad }]}>حذف البند</Text></Pressable>}
        </Card>
      ))}
      <Button label="+ إضافة بند" secondary onPress={() => setLines((ls) => [...ls, emptyLine()])} disabled={lines.length >= 50} />
      {built.ok && (
        <Card>
          <Row label="قبل الضريبة" value={sar(built.preview.net)} />
          <Row label="الضريبة 15٪ (تقديرية)" value={sar(built.preview.vat)} />
          <Row label="الإجمالي" value={sar(built.preview.total)} bold />
          <Text style={s.muted}>يحسب الخادم المبالغ النهائية ويوقّع الفاتورة ويرسلها للهيئة.</Text>
        </Card>
      )}
      {error && <Text style={s.error}>{error}</Text>}
      <Button label={busy ? "جارٍ الإصدار…" : "إصدار الفاتورة"} onPress={submit} disabled={!built.ok || busy} />
    </ScrollView>
  );
}
