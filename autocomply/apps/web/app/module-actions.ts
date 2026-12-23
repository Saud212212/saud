"use server";

import { redirect } from "next/navigation";
import { api, ApiError } from "@/lib/api";

/**
 * Server Functions for the compliance modules. Plain forms post here; the result comes back as
 * a short code in the URL (?ok= / ?error=) that the page maps to Arabic text.
 * دوال الخادم للوحدات؛ النتيجة تعود برمز قصير في الرابط تترجمه الصفحة.
 */
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const opt = (f: FormData, k: string) => (s(f, k) ? s(f, k) : null);
const bool = (f: FormData, k: string) => f.get(k) === "on";

function code(e: unknown): string {
  if (e instanceof ApiError) {
    const body = e.body as { error?: string } | null;
    return e.status === 429 ? "RATE_LIMITED" : body?.error ?? `HTTP_${e.status}`;
  }
  return "NETWORK";
}

async function run(page: string, ok: string, fn: () => Promise<unknown>): Promise<never> {
  let err: string | null = null;
  try {
    await fn();
  } catch (e) {
    // redirect() inside fn must propagate. / إعادة التوجيه يجب أن تمر.
    if (e && typeof e === "object" && "digest" in e) throw e;
    err = code(e);
  }
  redirect(`${page}?${err ? `error=${encodeURIComponent(err)}` : `ok=${ok}`}`);
}

// ---- Settings & ZATCA onboarding / الإعدادات والربط مع الهيئة ----
export async function saveSettingsAction(f: FormData) {
  const thresholds = ["LOW_GREEN", "MID_GREEN", "HIGH_GREEN", "PLATINUM"].map((b) => s(f, `nt_${b}`));
  await run("/settings", "SETTINGS_SAVED", () => api("/v1/settings", {
    method: "PUT", returnTo: "/settings",
    body: {
      vatFrequency: s(f, "vatFrequency"), zakatCalendar: s(f, "zakatCalendar"), salaryDueDay: Number(s(f, "salaryDueDay") || 1),
      molEstablishmentId: opt(f, "molEstablishmentId"), alertWebhookUrl: opt(f, "alertWebhookUrl"), bankOpeningBalance: s(f, "bankOpeningBalance") || "0",
      nitaqatActivity: opt(f, "nitaqatActivity"),
      nitaqatThresholds: thresholds.every((t) => t !== "")
        ? { LOW_GREEN: Number(thresholds[0]), MID_GREEN: Number(thresholds[1]), HIGH_GREEN: Number(thresholds[2]), PLATINUM: Number(thresholds[3]) }
        : null,
    },
  }));
}

export async function onboardEgsAction(f: FormData) {
  await run("/settings", "EGS_ONBOARDED", () => api("/v1/egs/onboard", {
    method: "POST", returnTo: "/settings",
    body: { environment: s(f, "environment"), otp: s(f, "otp"), branchName: s(f, "branchName"), industry: s(f, "industry"), city: s(f, "city"), invoiceTypes: s(f, "invoiceTypes") || "1100" },
  }));
}

export async function activateEgsAction(f: FormData) {
  await run("/settings", "EGS_ACTIVATED", () => api("/v1/egs/activate", { method: "POST", returnTo: "/settings", body: { invoiceTypes: s(f, "invoiceTypes") || "1100" } }));
}

// ---- HR / الموارد البشرية ----
export async function addEmployeeAction(f: FormData) {
  await run("/hr", "EMPLOYEE_ADDED", () => api("/v1/hr/employees", {
    method: "POST", returnTo: "/hr",
    body: {
      fullName: s(f, "fullName"), nationality: s(f, "nationality"), nationalId: opt(f, "nationalId"), gosiNumber: opt(f, "gosiNumber"),
      basicWage: s(f, "basicWage"), housingAllowance: s(f, "housingAllowance") || "0", otherAllowances: s(f, "otherAllowances") || "0",
      iban: opt(f, "iban"), jobTitle: opt(f, "jobTitle"), hireDate: s(f, "hireDate"), iqamaExpiry: opt(f, "iqamaExpiry"),
      workPermitExpiry: opt(f, "workPermitExpiry"), contractEndDate: opt(f, "contractEndDate"), gosiRegisteredWage: opt(f, "gosiRegisteredWage"),
      gosiFirstRegisteredAt: opt(f, "gosiFirstRegisteredAt"), gccNational: bool(f, "gccNational"), disabled: bool(f, "disabled"),
    },
  }));
}

export async function terminateEmployeeAction(f: FormData) {
  await run("/hr", "EMPLOYEE_UPDATED", () => api(`/v1/hr/employees/${s(f, "id")}`, { method: "PATCH", returnTo: "/hr", body: { terminatedAt: s(f, "terminatedAt") } }));
}

export async function createPayrollAction(f: FormData) {
  await run("/hr", "PAYROLL_CREATED", () => api("/v1/hr/payroll", { method: "POST", returnTo: "/hr", body: { period: s(f, "period") } }));
}

export async function approvePayrollAction(f: FormData) {
  await run("/hr", "PAYROLL_APPROVED", () => api(`/v1/hr/payroll/${s(f, "id")}/approve`, { method: "POST", returnTo: "/hr", body: {} }));
}

export async function payPayrollAction(f: FormData) {
  await run("/hr", "PAYROLL_PAID", () => api(`/v1/hr/payroll/${s(f, "id")}/paid`, { method: "POST", returnTo: "/hr", body: { paidAt: s(f, "paidAt") } }));
}

export interface SimState { error?: string; result?: { before: { ratePct: number; band: string | null }; after: { ratePct: number; band: string | null }; bandChanged: boolean } }

export async function simulateNitaqatAction(_: SimState, f: FormData): Promise<SimState> {
  const saudis = Math.max(0, Math.min(200, Number(s(f, "saudis") || 0)));
  const expats = Math.max(0, Math.min(200, Number(s(f, "expats") || 0)));
  const wage = s(f, "wage") || "4000";
  try {
    const result = await api<SimState["result"]>("/v1/hr/nitaqat/simulate", {
      method: "POST", returnTo: "/hr",
      body: { hire: [...Array.from({ length: saudis }, () => ({ national: true, gosiWage: wage })), ...Array.from({ length: expats }, () => ({ national: false, gosiWage: "3000" }))] },
    });
    return result ? { result } : {};
  } catch (e) {
    return { error: code(e) };
  }
}

// ---- Tax / الضريبة ----
export async function addPurchaseAction(f: FormData) {
  await run("/tax", "PURCHASE_ADDED", () => api("/v1/tax/purchases", {
    method: "POST", returnTo: "/tax",
    body: {
      supplierName: s(f, "supplierName"), supplierVatNumber: opt(f, "supplierVatNumber"), invoiceNumber: opt(f, "invoiceNumber"), issueDate: s(f, "issueDate"),
      type: s(f, "type") || "DOMESTIC", category: s(f, "category") || "S", netAmount: s(f, "netAmount"), vatAmount: s(f, "vatAmount") || "0",
      source: s(f, "source") || "MANUAL",
    },
  }));
}

export async function deletePurchaseAction(f: FormData) {
  await run("/tax", "PURCHASE_DELETED", () => api(`/v1/tax/purchases/${s(f, "id")}`, { method: "DELETE", returnTo: "/tax" }));
}

export async function addWhtAction(f: FormData) {
  await run("/tax", "WHT_ADDED", () => api("/v1/tax/wht", {
    method: "POST", returnTo: "/tax",
    body: { payeeName: s(f, "payeeName"), country: s(f, "country").toUpperCase(), type: s(f, "type"), relatedParty: bool(f, "relatedParty"), amount: s(f, "amount"), paidAt: s(f, "paidAt"), treatyRateBp: s(f, "treatyRatePct") ? Math.round(Number(s(f, "treatyRatePct")) * 100) : null },
  }));
}

export interface CaptureState {
  error?: string;
  fields?: { supplierName: string | null; supplierVatNumber: string | null; invoiceNumber: string | null; issueDate: string | null; totalInclVat: number | null; vatAmount: number | null; netAmount: number | null; source: string; confidence: number };
}

export async function captureInvoiceAction(_: CaptureState, f: FormData): Promise<CaptureState> {
  const qr = s(f, "qr");
  const file = f.get("image");
  try {
    if (qr) return { fields: await api<NonNullable<CaptureState["fields"]>>("/v1/tax/purchases/capture", { method: "POST", returnTo: "/tax", body: { qr } }) };
    if (file instanceof File && file.size > 0) {
      if (file.size > 5 * 1024 * 1024) return { error: "FILE_TOO_LARGE" };
      const imageBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
      return { fields: await api<NonNullable<CaptureState["fields"]>>("/v1/tax/purchases/capture", { method: "POST", returnTo: "/tax", body: { imageBase64, mimeType: file.type } }) };
    }
    return { error: "NOTHING_TO_READ" };
  } catch (e) {
    return { error: code(e) };
  }
}

export interface ZakatState { error?: string; result?: { zakatBase: number; zakat: number; flooredAtProfit: boolean; sources: number; deductions: number } }

export async function zakatAction(_: ZakatState, f: FormData): Promise<ZakatState> {
  const keys = ["paidUpCapital", "retainedEarnings", "statutoryReserves", "provisionsBeginningOfYear", "longTermLiabilities", "adjustedNetProfit", "netFixedAssets", "longTermInvestments", "accumulatedLosses"];
  try {
    const result = await api<ZakatState["result"]>("/v1/tax/zakat-estimate", { method: "POST", returnTo: "/tax", body: Object.fromEntries(keys.map((k) => [k, s(f, k) || "0"])) });
    return result ? { result } : {};
  } catch (e) {
    return { error: code(e) };
  }
}

// ---- Licences / التراخيص ----
export async function addLicenseAction(f: FormData) {
  await run("/licenses", "LICENSE_ADDED", () => api("/v1/licenses", {
    method: "POST", returnTo: "/licenses",
    body: { type: s(f, "type"), name: s(f, "name"), number: opt(f, "number"), issuer: opt(f, "issuer"), expiresAt: s(f, "expiresAt"), notes: opt(f, "notes") },
  }));
}

export async function deleteLicenseAction(f: FormData) {
  await run("/licenses", "LICENSE_DELETED", () => api(`/v1/licenses/${s(f, "id")}`, { method: "DELETE", returnTo: "/licenses" }));
}

// ---- Banking / البنوك ----
export async function importStatementAction(f: FormData) {
  const file = f.get("file");
  let csv = s(f, "csv");
  if (file instanceof File && file.size > 0) {
    if (file.size > 3 * 1024 * 1024) redirect("/banking?error=FILE_TOO_LARGE");
    csv = await file.text();
  }
  await run("/banking", "STATEMENT_IMPORTED", () => api("/v1/banking/statements", { method: "POST", returnTo: "/banking", body: { csv } }));
}

export async function reconcileAction() {
  await run("/banking", "RECONCILED", () => api("/v1/banking/reconcile", { method: "POST", returnTo: "/banking", body: {} }));
}

// ---- Invoices / الفواتير ----
export async function creditNoteAction(f: FormData) {
  const id = s(f, "invoiceId");
  await run(`/invoices/${id}`, "NOTE_ISSUED", () => api("/v1/invoices", {
    method: "POST", returnTo: `/invoices/${id}`,
    body: {
      profile: s(f, "profile"), kind: s(f, "kind"), billingReferenceId: s(f, "number"), noteReason: s(f, "reason"),
      ...(s(f, "buyerName") ? { buyer: { registrationName: s(f, "buyerName"), ...(s(f, "buyerVat") ? { vatNumber: s(f, "buyerVat") } : {}) } } : {}),
      lines: [{ name: s(f, "lineName"), quantity: 1, unitPrice: s(f, "amount"), category: "S" }],
    },
  }));
}

// ---- Assistant / المساعد ----
export interface ChatState { error?: string; messages: { role: "user" | "assistant"; content: string; sources?: { title: string; url: string }[] }[] }

export async function chatAction(prev: ChatState, f: FormData): Promise<ChatState> {
  const question = s(f, "question").slice(0, 1000);
  if (question.length < 2) return prev;
  try {
    const r = await api<{ answer: string; sources: { title: string; url: string }[] }>("/v1/ai/chat", {
      method: "POST", returnTo: "/assistant",
      body: { question, history: prev.messages.slice(-6).map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })) },
    });
    return { messages: [...prev.messages, { role: "user", content: question }, { role: "assistant", content: r.answer, sources: r.sources }] };
  } catch (e) {
    return { ...prev, error: code(e) };
  }
}

// ---- Integration API keys / مفاتيح الربط ----
export interface KeyState { error?: string; key?: string }

export async function createApiKeyAction(_: KeyState, f: FormData): Promise<KeyState> {
  try {
    const r = await api<{ key: string }>("/v1/api-keys", { method: "POST", returnTo: "/settings", body: { name: s(f, "name") } });
    return { key: r.key };
  } catch (e) {
    return { error: code(e) };
  }
}

export async function revokeApiKeyAction(f: FormData) {
  await run("/settings", "KEY_REVOKED", () => api(`/v1/api-keys/${s(f, "id")}`, { method: "DELETE", returnTo: "/settings" }));
}

// ---- e-commerce connectors / ربط المتاجر ----
export interface StoreState { error?: string; webhookUrl?: string; username?: string; password?: string; platform?: string }

export async function connectStoreAction(_: StoreState, f: FormData): Promise<StoreState> {
  const platform = s(f, "platform");
  try {
    const r = await api<{ webhookUrl: string; basicAuth?: { username: string; password: string } }>("/v1/integrations/stores", {
      method: "POST", returnTo: "/settings/integrations",
      body: { platform, name: s(f, "name"), ...(s(f, "externalStoreId") ? { externalStoreId: s(f, "externalStoreId") } : {}), ...(s(f, "secret") ? { secret: s(f, "secret") } : {}) },
    });
    return { platform, webhookUrl: r.webhookUrl, ...(r.basicAuth ? { username: r.basicAuth.username, password: r.basicAuth.password } : {}) };
  } catch (e) {
    return { error: code(e) };
  }
}

export async function disconnectStoreAction(f: FormData) {
  await run("/settings/integrations", "STORE_DISCONNECTED", () => api(`/v1/integrations/stores/${s(f, "id")}`, { method: "DELETE", returnTo: "/settings/integrations" }));
}

// ---- Add-ons / الخدمات الإضافية ----
/** Create the order, then send the browser to the payment page. / إنشاء الطلب ثم التحويل للدفع. */
export async function orderAddonAction(f: FormData) {
  const sku = s(f, "sku");
  const product = s(f, "product");
  let quantity = Math.max(1, Number(s(f, "quantity")) || 1);
  let details: Record<string, unknown>;
  if (product === "consulting") {
    details = { topic: s(f, "topic"), preferredTimes: ["time1", "time2", "time3"].map((k) => s(f, k)).filter(Boolean), ...(s(f, "phone") ? { phone: s(f, "phone") } : {}) };
  } else if (product === "course") {
    const attendees = s(f, "attendees").split(/\r?\n/).map((a) => a.trim()).filter(Boolean);
    quantity = Math.max(1, attendees.length);
    details = { attendees };
  } else {
    details = { from: s(f, "from"), to: s(f, "to") };
  }
  let url: string | null = null;
  let err: string | null = null;
  try {
    url = (await api<{ url: string }>("/v1/addons/orders", { method: "POST", returnTo: "/addons", body: { sku, quantity, details } })).url;
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    err = code(e);
  }
  if (err || !url) redirect(`/addons?error=${encodeURIComponent(err ?? "CHECKOUT_FAILED")}`);
  redirect(url);
}
