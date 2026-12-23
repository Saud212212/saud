import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { DisabledPayments, parseLicense, withLicense } from "../src/services/onprem.js";
import { MemoryStore } from "../src/store/memory.js";
import { MemoryModulesStore } from "../src/store/modules-memory.js";
import { makeApp, onboardTestEgs, signupBody } from "./harness.js";

const simplified = { profile: "simplified", lines: [{ name: "خدمة", quantity: 1, unitPrice: "100.00" }] };

describe("on-premise licence", () => {
  it("parses the licence through the end of the day in Riyadh", () => {
    expect(parseLicense(undefined, undefined)).toBeNull();
    expect(parseLicense("ENTERPRISE", "2027-12-31")!.until.toISOString()).toBe("2027-12-31T20:59:59.999Z");
    expect(() => parseLicense("GOLD", "2027-12-31")).toThrow(/LICENSE_PLAN/);
    expect(() => parseLicense("BASIC", "31/12/2027")).toThrow(/LICENSE_UNTIL/);
  });

  it("gives every tenant the licensed plan, past the trial, and stops at the licence date", async () => {
    let now = new Date("2027-01-10T09:00:00Z");
    const base = new MemoryStore();
    const store = withLicense(base, parseLicense("ENTERPRISE", "2027-03-31")!);
    const { app } = await makeApp(store, () => now, new MemoryModulesStore(base), { payments: new DisabledPayments() });
    const body = signupBody() as { email: string; password: string };
    const res = await app.inject({ method: "POST", url: "/v1/auth/signup", payload: body });
    const login = async () => (await app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: body.email, password: body.password } })).json() as { accessToken: string };
    const { accessToken, tenantId } = res.json() as { accessToken: string; tenantId: string };
    const auth = { authorization: `Bearer ${accessToken}` };
    await onboardTestEgs(base, tenantId);

    const me = (await app.inject({ method: "GET", url: "/v1/auth/me", headers: auth })).json();
    expect(me.subscription).toMatchObject({ planId: "ENTERPRISE", status: "ACTIVE" });
    // Enterprise-only feature, available on day one. / ميزة المؤسسات متاحة.
    expect((await app.inject({ method: "GET", url: "/v1/api-keys", headers: auth })).statusCode).toBe(200);

    // Payments are off: checkout and add-on orders refuse cleanly. / الدفع معطّل.
    const checkout = await app.inject({ method: "POST", url: "/v1/billing/checkout", headers: auth, payload: { plan: "BASIC" } });
    expect(checkout.statusCode).toBe(409);
    expect(checkout.json()).toMatchObject({ error: "PAYMENTS_DISABLED" });

    // Long after the 14-day trial, still active. / بعد انتهاء التجربة.
    now = new Date("2027-03-01T09:00:00Z");
    const auth2 = { authorization: `Bearer ${(await login()).accessToken}` };
    expect((await app.inject({ method: "POST", url: "/v1/invoices", headers: auth2, payload: simplified })).statusCode).toBe(201);

    // After the licence date, issuance stops. / بعد انتهاء الترخيص يتوقف الإصدار.
    now = new Date("2027-04-01T09:00:00Z");
    const late = await login();
    expect((await app.inject({ method: "POST", url: "/v1/invoices", headers: { authorization: `Bearer ${late.accessToken}` }, payload: simplified })).statusCode).toBe(402);
  });

  it("requires a licence when payments are off, and both licence settings together", () => {
    const base = {
      NODE_ENV: "production", JWT_SECRET: "j".repeat(48), SECRETS_KEY: Buffer.alloc(32, 7).toString("base64"),
      DATABASE_URL_SYSTEM: "postgresql://o@db/x", DATABASE_URL_APP: "postgresql://a@db/x", ARCHIVE_DIR: "/archive", PAYMENT_PROVIDER: "none",
    };
    expect(() => loadConfig(base as NodeJS.ProcessEnv)).toThrow(/LICENSE_PLAN/);
    expect(() => loadConfig({ ...base, LICENSE_PLAN: "ENTERPRISE" } as NodeJS.ProcessEnv)).toThrow(/LICENSE_UNTIL/);
    expect(loadConfig({ ...base, LICENSE_PLAN: "ENTERPRISE", LICENSE_UNTIL: "2028-01-31" } as NodeJS.ProcessEnv).PAYMENT_PROVIDER).toBe("none");
  });
});
