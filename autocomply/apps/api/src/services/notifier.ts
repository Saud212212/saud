import { lookup } from "node:dns/promises";
import type { Alert } from "./insights.js";

/**
 * Delivery of the daily alert digest. The webhook target (e.g. a Slack/Teams incoming webhook or
 * the customer's own system) is configured per tenant; only https URLs are accepted.
 * إرسال ملخص التنبيهات اليومي إلى رابط يحدده العميل (https فقط).
 */
export interface Notifier {
  send(tenantId: string, target: string, alerts: readonly Alert[]): Promise<void>;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal; redirect?: "error" }) => Promise<{ status: number }>;

const privateV4 = (ip: string) => {
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
};
const privateV6 = (ip: string) => {
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
};

/** Reject URLs that point at private networks (SSRF). / منع الوصول للشبكات الداخلية. */
export function isSafeWebhookUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) && privateV4(h)) return false;
  if (h.startsWith("[") || h.includes(":")) return false; // no raw IPv6 literals
  return true;
}

type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;
const defaultResolver: Resolver = (host) => lookup(host, { all: true });

export class WebhookNotifier implements Notifier {
  constructor(private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike, private readonly resolve: Resolver = defaultResolver) {}
  async send(_tenantId: string, target: string, alerts: readonly Alert[]) {
    if (!isSafeWebhookUrl(target)) throw new Error("Unsafe webhook URL");
    // Also check what the name resolves to (blocks DNS names pointing at internal hosts).
    const addrs = await this.resolve(new URL(target).hostname);
    if (!addrs.length || addrs.some((a) => (a.family === 4 ? privateV4(a.address) : privateV6(a.address)))) throw new Error("Webhook host resolves to a private address");
    const text = alerts.map((a) => `• ${a.titleAr}${a.dueDate ? ` (${a.dueDate})` : ""}`).join("\n");
    const res = await this.fetchImpl(target, {
      method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error",
      body: JSON.stringify({ text: `تنبيهات AutoComply اليوم:\n${text}`, alerts }), signal: AbortSignal.timeout(10_000),
    });
    if (res.status >= 300) throw new Error(`Webhook returned ${res.status}`);
  }
}

/**
 * Daily digest: alerts that are due a reminder today (15/7/3/1 for filings, 90…1 for licences)
 * plus every HIGH alert. / الملخص اليومي: تنبيهات أيام التذكير وكل التنبيهات العالية.
 */
export function digestAlerts(alerts: readonly Alert[]): Alert[] {
  return alerts.filter((a) => a.remindToday || a.severity === "HIGH");
}
