import { randomBytes } from "node:crypto";
import { vi } from "vitest";
import type { SubmissionResult } from "@autocomply/zatca";
import { HyperPayProvider, MoyasarProvider, TapProvider } from "@autocomply/payments";
import { buildApp, type AppDeps } from "../src/app.js";
import { MemoryStore } from "../src/store/memory.js";
import { MemoryModulesStore } from "../src/store/modules-memory.js";
import type { ModulesStore } from "../src/store/modules-types.js";
import { encryptSecret } from "../src/crypto.js";
import type { ZatcaSubmitter } from "../src/services/zatca-submitter.js";
import type { Store } from "../src/store/types.js";
import { TEST_CERTIFICATE_PEM, TEST_PRIVATE_KEY_PEM } from "../../../packages/zatca/test/fixtures/test-egs.js";

export const JWT_SECRET = "integration-test-secret-at-least-32-chars!!";
export const SECRETS_KEY = randomBytes(32).toString("base64");
export const WEBHOOK_SECRET = "webhook-secret-123456";
export const TAP_SECRET = "sk_test_tap_secret";
export const HYPERPAY_KEY = "a".repeat(64);
export const OPS_TOKEN = "ops-token-for-tests-0123456789abcdef";

export class FakeSubmitter implements ZatcaSubmitter {
  calls: { mode: string; uuid: string }[] = [];
  fail = false;
  reject = false;
  async submit(_e: unknown, _s: string, mode: "report" | "clear", p: { uuid: string }): Promise<SubmissionResult> {
    this.calls.push({ mode, uuid: p.uuid });
    if (this.fail) throw new Error("ZATCA unreachable");
    if (this.reject) return { httpStatus: 400, status: "NOT_REPORTED", warnings: [], errors: [{ type: "ERROR", code: "BR-KSA-01", category: "x", message: "bad", status: "ERROR" }] };
    return { httpStatus: 200, status: mode === "clear" ? "CLEARED" : "REPORTED", warnings: [], errors: [] };
  }
}

export async function makeApp(store: Store, clock?: () => Date, modules?: ModulesStore, extra: Partial<AppDeps> = {}) {
  const submitter = new FakeSubmitter();
  const fetchMock = vi.fn().mockResolvedValue({ status: 201, json: async () => ({ id: "moy_inv_1", url: "https://checkout.moyasar.test/1", status: "initiated" }) });
  const app = await buildApp({
    store, modules: modules ?? new MemoryModulesStore(store as MemoryStore), ...extra, submitter, payments: extra.payments ?? new MoyasarProvider("sk_test", WEBHOOK_SECRET, fetchMock),
    extraPaymentProviders: [
      new TapProvider(TAP_SECRET, "http://localhost:4000/v1/webhooks/payments/tap"),
      new HyperPayProvider({ accessToken: "t", entityId: "e", brands: "VISA MASTER", webhookKeyHex: HYPERPAY_KEY, mode: "test", widgetPageUrl: "http://localhost:3000/pay/hyperpay" }),
    ],
    jwtSecret: JWT_SECRET, secretsKey: SECRETS_KEY,
    corsOrigins: ["http://localhost:3000"], publicAppUrl: "http://localhost:3000", opsApiToken: OPS_TOKEN, ...(clock ? { clock } : {}),
  });
  return { app, submitter, fetchMock };
}

/** Put the tenant's EGS into COMPLIANCE state with the test certificate. / تهيئة وحدة الفوترة للاختبار. */
export async function onboardTestEgs(store: Store, tenantId: string, environment: "sandbox" | "production" = "sandbox") {
  await store.upsertEgs(tenantId, {
    name: "Main", environment, status: "COMPLIANCE", certificate: TEST_CERTIFICATE_PEM,
    privateKeyEnc: encryptSecret(TEST_PRIVATE_KEY_PEM, SECRETS_KEY), csidSecretEnc: encryptSecret("csid-secret", SECRETS_KEY),
  });
}

let seq = 0;
/** Unique valid VAT number per call. / رقم ضريبي فريد صالح. */
export function vatNo(): string {
  seq += 1;
  return `3${String(Date.now() % 1e9).padStart(9, "0")}${String(seq).padStart(4, "0")}3`;
}

export const signupBody = (over: Record<string, unknown> = {}) => ({
  email: `owner${Date.now()}${Math.random().toString(36).slice(2, 6)}@example.com`,
  password: "Very-strong-pass-2026",
  fullName: "سارة العتيبي",
  plan: "BASIC",
  company: { legalNameAr: "مؤسسة الاختبار", vatNumber: vatNo(), crNumber: "1010123456", street: "طريق الملك فهد", buildingNumber: "1234", citySubdivision: "العليا", city: "الرياض", postalZone: "12345" },
  ...over,
});
