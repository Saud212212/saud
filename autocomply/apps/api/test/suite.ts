import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";
import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { totpCode } from "@autocomply/auth";
import { tapHashInput } from "@autocomply/payments";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sallaOrder, zidOrder } from "./store-fixtures.js";
import { readZip } from "./zip-read.js";
import { DirectoryArchive } from "../src/services/archive.js";
import { jobHandlers } from "../src/jobs.js";
import { readQr, sha256Base64, stripForHash } from "@autocomply/zatca";
import type { ModulesStore } from "../src/store/modules-types.js";
import type { Store } from "../src/store/types.js";
import { HYPERPAY_KEY, OPS_TOKEN, makeApp, onboardTestEgs, signupBody, TAP_SECRET, WEBHOOK_SECRET } from "./harness.js";

type Ctx = Awaited<ReturnType<typeof makeApp>>;

/**
 * Behavioural API suite, run against every Store adapter.
 * مجموعة اختبارات تكامل تُشغَّل على كل محوّلات التخزين.
 */
export function apiSuite(name: string, makeStores: () => { store: Store; modules: ModulesStore }) {
  describe(`API (${name})`, () => {
    const setup = async (clock?: () => Date) => {
      const { store, modules } = makeStores();
      const ctx = await makeApp(store, clock, modules);
      return { store, modules, ...ctx };
    };
    const signup = async (app: FastifyInstance, over: Record<string, unknown> = {}) => {
      const body = signupBody(over);
      const res = await app.inject({ method: "POST", url: "/v1/auth/signup", payload: body });
      expect(res.statusCode).toBe(201);
      return { ...(res.json() as { accessToken: string; refreshToken: string; tenantId: string }), body };
    };
    const auth = (t: string) => ({ authorization: `Bearer ${t}` });
    const simplified = { profile: "simplified", lines: [{ name: "اشتراك", quantity: 1, unitPrice: "100.00" }] };

    it("signs up, rejects duplicates, weak passwords and invalid VAT numbers", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const dup = await app.inject({ method: "POST", url: "/v1/auth/signup", payload: signupBody({ email: s.body.email }) });
      expect(dup.statusCode).toBe(409);
      const weak = await app.inject({ method: "POST", url: "/v1/auth/signup", payload: signupBody({ password: "short" }) });
      expect(weak.statusCode).toBe(400);
      const bad = signupBody();
      (bad.company as { vatNumber: string }).vatNumber = "123";
      expect((await app.inject({ method: "POST", url: "/v1/auth/signup", payload: bad })).statusCode).toBe(400);
    });

    it("logs in, rotates refresh tokens and detects reuse", async () => {
      const { app } = await setup();
      const s = await signup(app);
      expect((await app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: s.body.email, password: "wrong-password-123" } })).statusCode).toBe(401);
      expect((await app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: s.body.email, password: s.body.password } })).statusCode).toBe(200);
      const r1 = await app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: s.refreshToken } });
      expect(r1.statusCode).toBe(200);
      const newer = r1.json().refreshToken as string;
      const reuse = await app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: s.refreshToken } });
      expect(reuse.statusCode).toBe(401);
      // Reuse revoked the whole family, including the newer token.
      expect((await app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: newer } })).statusCode).toBe(401);
    });

    it("requires authentication and returns the profile", async () => {
      const { app } = await setup();
      expect((await app.inject({ method: "GET", url: "/v1/invoices" })).statusCode).toBe(401);
      expect((await app.inject({ method: "GET", url: "/v1/invoices", headers: { authorization: "Bearer forged.token.value" } })).statusCode).toBe(401);
      const s = await signup(app);
      const me = await app.inject({ method: "GET", url: "/v1/auth/me", headers: auth(s.accessToken) });
      expect(me.json()).toMatchObject({ role: "OWNER", subscription: { planId: "BASIC", status: "TRIALING" } });
    });

    it("refuses real invoices on a production unit that only has a compliance CSID", async () => {
      const { app, store, submitter } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId, "production");
      const res = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe("EGS_NOT_ACTIVE");
      expect(submitter.calls).toHaveLength(0);
    });

    it("enrols TOTP two-factor auth and requires it at login, with one-time recovery codes", async () => {
      let t = new Date("2026-12-24T09:00:00Z");
      const { app } = await setup(() => t);
      const s = await signup(app);
      const login = () => app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: s.body.email, password: s.body.password } });
      const tick = () => { t = new Date(t.getTime() + 30_000); };

      expect((await app.inject({ method: "POST", url: "/v1/auth/mfa/setup", headers: auth(s.accessToken), payload: { password: "wrong-password-123" } })).statusCode).toBe(401);
      const setupRes = (await app.inject({ method: "POST", url: "/v1/auth/mfa/setup", headers: auth(s.accessToken), payload: { password: s.body.password } })).json();
      expect(setupRes.otpauthUri).toContain(`secret=${setupRes.secret}`);
      expect((await app.inject({ method: "POST", url: "/v1/auth/mfa/enable", headers: auth(s.accessToken), payload: { code: "000000" } })).statusCode).toBe(400);
      const enabled = (await app.inject({ method: "POST", url: "/v1/auth/mfa/enable", headers: auth(s.accessToken), payload: { code: totpCode(setupRes.secret, t) } })).json();
      expect(enabled.recoveryCodes).toHaveLength(10);
      expect((await app.inject({ method: "GET", url: "/v1/auth/me", headers: auth(s.accessToken) })).json().user.mfaEnabled).toBe(true);

      // Password alone no longer yields tokens.
      tick();
      const step1 = (await login()).json();
      expect(step1).toMatchObject({ mfaRequired: true });
      expect(step1.accessToken).toBeUndefined();
      // The MFA token is not an access token.
      expect((await app.inject({ method: "GET", url: "/v1/invoices", headers: auth(step1.mfaToken) })).statusCode).toBe(401);
      const verify = (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/v1/auth/mfa/verify", payload: { mfaToken: step1.mfaToken, ...payload } });
      expect((await verify({ code: "123456" })).statusCode).toBe(401);
      const code = totpCode(setupRes.secret, t);
      const ok = await verify({ code });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().accessToken).toBeTruthy();
      expect((await verify({ code })).statusCode).toBe(401); // replay refused

      // Recovery code: works once.
      const rc = enabled.recoveryCodes[0] as string;
      expect((await verify({ recoveryCode: rc.toLowerCase() })).statusCode).toBe(200);
      expect((await verify({ recoveryCode: rc })).statusCode).toBe(401);
      expect((await app.inject({ method: "GET", url: "/v1/auth/mfa", headers: auth(s.accessToken) })).json()).toEqual({ enabled: true, recoveryCodesLeft: 9 });

      // Disable needs password + a fresh code.
      tick();
      const dis = await app.inject({ method: "POST", url: "/v1/auth/mfa/disable", headers: auth(s.accessToken), payload: { password: s.body.password, code: totpCode(setupRes.secret, t) } });
      expect(dis.json()).toEqual({ enabled: false });
      expect((await login()).json().accessToken).toBeTruthy();
    });

    it("refuses to issue before ZATCA onboarding", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const res = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified });
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toBe("EGS_NOT_ONBOARDED");
    });

    it("issues, signs, chains and reports simplified invoices", async () => {
      const { app, store, submitter } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const r1 = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified });
      expect(r1.statusCode).toBe(201);
      const inv1 = r1.json();
      expect(inv1).toMatchObject({ status: "REPORTED", icv: 1, totalExclVat: 10000, totalVat: 1500, totalInclVat: 11500 });
      expect(readQr(inv1.qr)[4]).toBe("115.00");
      const r2 = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified });
      const inv2 = r2.json();
      expect(inv2.icv).toBe(2);
      const xml2 = (await app.inject({ method: "GET", url: `/v1/invoices/${inv2.id}/xml`, headers: auth(s.accessToken) })).body;
      expect(xml2).toContain(inv1.invoiceHash); // PIH chain
      expect(sha256Base64(stripForHash(xml2))).toBe(inv2.invoiceHash);
      expect(submitter.calls.map((c) => c.mode)).toEqual(["report", "report"]);
      const list = await app.inject({ method: "GET", url: "/v1/invoices", headers: auth(s.accessToken) });
      expect(list.json().items).toHaveLength(2);

      // Chart series: last 6 months, current month holds both invoices, earlier months zero-filled.
      const series = (await app.inject({ method: "GET", url: "/v1/dashboard/series?months=6", headers: auth(s.accessToken) })).json();
      expect(series.months).toHaveLength(6);
      expect(series.months.at(-1)).toMatchObject({ invoices: 2, sales: 20000, vat: 3000 });
      expect(series.months[0]).toMatchObject({ invoices: 0, sales: 0 });
      expect((await app.inject({ method: "GET", url: "/v1/dashboard/series?months=99", headers: auth(s.accessToken) })).statusCode).toBe(400);
    });

    it("validates standard invoices and clears them", async () => {
      const { app, store, submitter } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const noBuyer = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: { ...simplified, profile: "standard" } });
      expect(noBuyer.statusCode).toBe(422);
      const ok = await app.inject({
        method: "POST", url: "/v1/invoices", headers: auth(s.accessToken),
        payload: { ...simplified, profile: "standard", buyer: { registrationName: "شركة المشتري", vatNumber: "300000000000003", address: { street: "s", buildingNumber: "4321", citySubdivision: "d", city: "Jeddah", postalZone: "23456" } } },
      });
      expect(ok.statusCode).toBe(201);
      expect(ok.json()).toMatchObject({ status: "CLEARED", customerName: "شركة المشتري" });
      expect(submitter.calls.at(-1)?.mode).toBe("clear");
    });

    it("keeps invoices as PENDING_RETRY when ZATCA is down and REJECTED on validation errors", async () => {
      const { app, store, submitter } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      submitter.fail = true;
      expect((await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified })).json().status).toBe("PENDING_RETRY");
      submitter.fail = false;
      submitter.reject = true;
      expect((await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified })).json().status).toBe("REJECTED");
      const dash = (await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(s.accessToken) })).json();
      expect(dash.stats).toMatchObject({ pendingRetry: 1, rejected: 1, invoicesThisMonth: 1 });
      expect(dash.health.score).toBe(75);
      expect(dash.deadlines.map((d: { kind: string }) => d.kind)).toEqual(["VAT_RETURN", "ZAKAT_RETURN"]);
    });

    it("isolates tenants", async () => {
      const { app, store } = await setup();
      const a = await signup(app);
      const b = await signup(app);
      await onboardTestEgs(store, a.tenantId);
      const inv = (await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(a.accessToken), payload: simplified })).json();
      expect((await app.inject({ method: "GET", url: `/v1/invoices/${inv.id}`, headers: auth(b.accessToken) })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: `/v1/invoices/${inv.id}/xml`, headers: auth(b.accessToken) })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: "/v1/invoices", headers: auth(b.accessToken) })).json().items).toHaveLength(0);
    });

    it("creates payment links and applies authenticated, idempotent webhooks", async () => {
      const { app, store } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const inv = (await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified })).json();
      const link = await app.inject({ method: "POST", url: `/v1/invoices/${inv.id}/payment-link`, headers: auth(s.accessToken) });
      expect(link.json()).toEqual({ url: "https://checkout.moyasar.test/1", amount: 11500 });
      const hook = (secret: string, id = `pay_${inv.id}`) => JSON.stringify({ secret_token: secret, data: { id, amount: 11500, status: "paid", metadata: { reference: `inv:${s.tenantId}:${inv.id}` } } });
      const post = (payload: string) => app.inject({ method: "POST", url: "/v1/webhooks/payments", headers: { "content-type": "application/json" }, payload });
      expect((await post(hook("wrong-secret-0000000"))).statusCode).toBe(401);
      expect((await post(hook(WEBHOOK_SECRET))).json()).toEqual({ ok: true });
      expect((await post(hook(WEBHOOK_SECRET))).json()).toEqual({ duplicate: true });
      const after = (await app.inject({ method: "GET", url: `/v1/invoices/${inv.id}`, headers: auth(s.accessToken) })).json();
      expect(after.amountPaid).toBe(11500);
      expect((await app.inject({ method: "POST", url: `/v1/invoices/${inv.id}/payment-link`, headers: auth(s.accessToken) })).statusCode).toBe(409);
    });

    it("accepts Tap and HyperPay webhooks on their own routes", async () => {
      const { app, store } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const inv = (await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified })).json();
      const ref = `inv:${s.tenantId}:${inv.id}`;

      // Tap: 50 SAR, hashstring signed with the secret key.
      const charge = { id: `chg_${inv.id}`, status: "CAPTURED", amount: 50, currency: "SAR", reference: { gateway: "", payment: "p1" }, transaction: { created: "1798000000000" }, metadata: { udf1: ref } };
      const sig = createHmac("sha256", TAP_SECRET).update(tapHashInput(charge)).digest("hex");
      const tap = (h: string) => app.inject({ method: "POST", url: "/v1/webhooks/payments/tap", headers: { "content-type": "application/json", hashstring: h }, payload: JSON.stringify(charge) });
      expect((await tap("0".repeat(64))).statusCode).toBe(401);
      expect((await tap(sig)).json()).toEqual({ ok: true });

      // HyperPay: the rest (65 SAR), encrypted text/plain body.
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", Buffer.from(HYPERPAY_KEY, "hex"), iv);
      const plain = JSON.stringify({ type: "PAYMENT", payload: { id: `hp_${inv.id}`, paymentType: "DB", amount: "65.00", currency: "SAR", merchantTransactionId: ref, result: { code: "000.000.000" } } });
      const body = Buffer.concat([c.update(plain), c.final()]).toString("hex");
      const hp = await app.inject({ method: "POST", url: "/v1/webhooks/payments/hyperpay", headers: { "content-type": "text/plain", "x-initialization-vector": iv.toString("hex"), "x-authentication-tag": c.getAuthTag().toString("hex") }, payload: body });
      expect(hp.json()).toEqual({ ok: true });
      expect((await app.inject({ method: "GET", url: `/v1/invoices/${inv.id}`, headers: auth(s.accessToken) })).json().amountPaid).toBe(11500);
      expect((await app.inject({ method: "POST", url: "/v1/webhooks/payments/paypal", headers: { "content-type": "application/json" }, payload: "{}" })).statusCode).toBe(404);
    });

    it("exports a period as ZIP and archives final invoices write-once", async () => {
      const { app, store, modules } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const issued: { id: string; number: string; uuid: string; status: string }[] = [];
      for (const name of ["=HYPERLINK(1)", "قهوة"]) {
        const r = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: { ...simplified, buyer: { registrationName: name } } });
        expect(r.statusCode).toBe(201);
        issued.push(r.json());
      }
      const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10); // Riyadh day
      const ex = await app.inject({ method: "GET", url: `/v1/invoices/export?from=${today}&to=${today}`, headers: auth(s.accessToken) });
      expect(ex.statusCode).toBe(200);
      expect(ex.headers["content-type"]).toBe("application/zip");
      const files = readZip(ex.rawPayload);
      expect(files.size).toBe(3);
      const csv = files.get("invoices.csv")!.toString("utf8");
      expect(csv.split("\r\n")).toHaveLength(4); // header, two rows, trailing newline
      expect(csv).toContain(`"'=HYPERLINK(1)"`); // formula neutralised
      const xmlName = `xml/${issued[0]!.number.replace(/[^A-Za-z0-9._-]/g, "_")}_${issued[0]!.uuid}.xml`;
      expect(files.get(xmlName)!.toString("utf8")).toBe(
        (await app.inject({ method: "GET", url: `/v1/invoices/${issued[0]!.id}/xml`, headers: auth(s.accessToken) })).body,
      );
      expect((await app.inject({ method: "GET", url: "/v1/invoices/export?from=2020-01-01&to=2026-12-31", headers: auth(s.accessToken) })).statusCode).toBe(400);
      expect((await app.inject({ method: "GET", url: "/v1/invoices/export?from=x&to=y", headers: auth(s.accessToken) })).statusCode).toBe(400);

      // Archive job: copies each final invoice once, never overwrites. / الأرشفة مرة واحدة.
      const final = issued.filter((i) => i.status === "REPORTED" || i.status === "CLEARED").length;
      expect(final).toBe(2);
      const dir = await mkdtemp(join(tmpdir(), "ac-archive-"));
      const h = jobHandlers({ retry: undefined as never, insights: undefined as never, notifier: undefined as never, modules, archive: new DirectoryArchive(dir) });
      const before = (await app.inject({ method: "GET", url: "/v1/invoices/archive-status", headers: auth(s.accessToken) })).json();
      expect(before).toEqual({ archived: 0, pending: 2 });
      const r1 = await h.invoiceArchive();
      expect(r1.archived).toBeGreaterThanOrEqual(2);
      expect((await h.invoiceArchive()).archived).toBe(0);
      expect((await app.inject({ method: "GET", url: "/v1/invoices/archive-status", headers: auth(s.accessToken) })).json()).toEqual({ archived: 2, pending: 0 });
      const tenantDir = join(dir, "invoices", s.tenantId);
      const year = (await readdir(tenantDir))[0]!;
      const month = (await readdir(join(tenantDir, year)))[0]!;
      const archivedFiles = await readdir(join(tenantDir, year, month));
      expect(archivedFiles).toHaveLength(2);
      expect(await readFile(join(tenantDir, year, month, archivedFiles.find((f) => f.endsWith(`${issued[1]!.uuid}.xml`))!), "utf8")).toContain("<Invoice");
    });

    it("serves the OpenAPI document without authentication", async () => {
      const { app } = await setup();
      const r = await app.inject({ method: "GET", url: "/v1/openapi.json" });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toMatchObject({ openapi: "3.1.0", paths: { "/v1/invoices": { post: { operationId: "issueInvoice" } } } });
    });

    it("turns signed Salla and Zid orders into invoices exactly once", async () => {
      const { app, store } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const secret = "salla-signing-secret-0001";
      const salla = await app.inject({ method: "POST", url: "/v1/integrations/stores", headers: auth(s.accessToken), payload: { platform: "salla", name: "متجري", externalStoreId: "1305146709", secret } });
      expect(salla.statusCode).toBe(201);
      const conn = salla.json();
      const hookUrl = new URL(conn.webhookUrl).pathname;
      const send = (body: unknown, sig?: string) => {
        const raw = JSON.stringify(body);
        return app.inject({ method: "POST", url: hookUrl, headers: { "content-type": "application/json", "x-salla-signature": sig ?? createHmac("sha256", secret).update(raw).digest("hex") }, payload: raw });
      };
      expect((await send(sallaOrder(), "0".repeat(64))).statusCode).toBe(401);
      expect((await send({ ...sallaOrder(), merchant: 999 })).statusCode).toBe(401);
      expect((await send(sallaOrder({ is_pending_payment: true }))).json()).toEqual({ status: "WAITING" });
      const issued = (await send(sallaOrder())).json();
      expect(issued.status).toBe("ISSUED");
      const inv = (await app.inject({ method: "GET", url: `/v1/invoices/${issued.invoiceId}`, headers: auth(s.accessToken) })).json();
      expect(inv).toMatchObject({ profile: "simplified", totalInclVat: 22540 });
      expect((await send(sallaOrder())).json()).toEqual({ duplicate: true });
      expect((await send({ ...sallaOrder(), event: "order.refunded" })).json()).toEqual({ status: "REVIEW" });
      const orders = (await app.inject({ method: "GET", url: `/v1/integrations/stores/${conn.id}/orders`, headers: auth(s.accessToken) })).json().items;
      expect(orders).toHaveLength(1);
      expect(orders[0]).toMatchObject({ status: "REVIEW", invoiceId: issued.invoiceId, orderNumber: "41027662" });

      // Zid: basic auth with the generated password; mismatched total goes to review.
      const zid = (await app.inject({ method: "POST", url: "/v1/integrations/stores", headers: auth(s.accessToken), payload: { platform: "zid", name: "زد" } })).json();
      expect(zid.basicAuth.username).toBe("autocomply");
      const zidSend = (body: unknown, pw = zid.basicAuth.password as string) => app.inject({
        method: "POST", url: new URL(zid.webhookUrl).pathname,
        headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from(`autocomply:${pw}`).toString("base64")}` }, payload: JSON.stringify(body),
      });
      expect((await zidSend(zidOrder(), "wrong")).statusCode).toBe(401);
      expect((await zidSend(zidOrder())).json().status).toBe("ISSUED");
      expect((await zidSend(zidOrder({ id: 2, order_total: "50.00" }))).json()).toEqual({ status: "REVIEW" });
      expect((await app.inject({ method: "GET", url: "/v1/integrations/stores", headers: auth(s.accessToken) })).json().items).toHaveLength(2);
      expect((await app.inject({ method: "DELETE", url: `/v1/integrations/stores/${zid.id}`, headers: auth(s.accessToken) })).statusCode).toBe(204);
      expect((await zidSend(zidOrder())).statusCode).toBe(404);
    });

    it("sells add-ons: the paid report is delivered once, consulting is scheduled by operations", async () => {
      const { app, store, fetchMock } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      for (const price of ["100.00", "250.00"]) {
        await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: { profile: "simplified", lines: [{ name: "خدمة", quantity: 1, unitPrice: price }] } });
      }
      const catalog = (await app.inject({ method: "GET", url: "/v1/addons/catalog", headers: auth(s.accessToken) })).json();
      expect(catalog.find((c: { sku: string }) => c.sku === "financial-report")).toMatchObject({ unitPrice: 9900, priceWithVat: 11385 });
      expect(catalog.find((c: { sku: string }) => c.sku === "consulting-hour")).toMatchObject({ unitPrice: 50000 });

      const today = new Date().toISOString().slice(0, 10);
      const order = async (payload: Record<string, unknown>) => app.inject({ method: "POST", url: "/v1/addons/orders", headers: auth(s.accessToken), payload });
      expect((await order({ sku: "financial-report", details: { from: "2020-01-01", to: today } })).json()).toEqual({ error: "REPORT_RANGE" });
      expect((await order({ sku: "course-vat", quantity: 2, details: { attendees: ["أحمد"] } })).json()).toEqual({ error: "ATTENDEES_COUNT" });
      expect((await order({ sku: "nope", details: {} })).statusCode).toBe(404);
      const created = await order({ sku: "financial-report", details: { from: `${today.slice(0, 4)}-01-01`, to: today } });
      expect(created.statusCode).toBe(201);
      const { order: rep, url } = created.json();
      expect(url).toContain("checkout");
      expect(rep).toMatchObject({ status: "PENDING", amount: 11385, hasResult: false });

      const pay = (reference: string, amount: number, id: string) => app.inject({
        method: "POST", url: "/v1/webhooks/payments", headers: { "content-type": "application/json" },
        payload: JSON.stringify({ secret_token: WEBHOOK_SECRET, data: { id, amount, status: "paid", metadata: { reference } } }),
      });
      expect((await pay(`addon:${s.tenantId}:${rep.id}`, 100, `a_low_${rep.id}`)).json()).toMatchObject({ reason: "amount_mismatch" });
      expect((await pay(`addon:${s.tenantId}:${rep.id}`, 11385, `a_ok_${rep.id}`)).json()).toEqual({ ok: true });
      expect((await pay(`addon:${s.tenantId}:${rep.id}`, 11385, `a_again_${rep.id}`)).json()).toEqual({ duplicate: true });
      const delivered = (await app.inject({ method: "GET", url: `/v1/addons/orders/${rep.id}`, headers: auth(s.accessToken) })).json();
      expect(delivered.status).toBe("FULFILLED");
      expect(delivered.result.totals).toMatchObject({ invoices: 2, sales: 35000, vat: 5250 });
      expect(delivered.result.topCustomers[0]).toMatchObject({ amount: 40250, sharePct: 100 });
      expect(delivered.result.health.score).toBeTypeOf("number");

      // Gateway down: the order is canceled, not left pending. / تعذّر الدفع يلغي الطلب.
      fetchMock.mockRejectedValueOnce(new Error("gateway down"));
      const down = await order({ sku: "course-hr", details: { attendees: ["سارة"] } });
      expect(down.json()).toEqual({ error: "PAYMENT_GATEWAY_ERROR" });
      const canceled = (await app.inject({ method: "GET", url: "/v1/addons/orders", headers: auth(s.accessToken) })).json().items.find((o: { sku: string }) => o.sku === "course-hr");
      expect(canceled.status).toBe("CANCELED");

      // Consulting: paid → operations schedules with a note the customer sees.
      const c = (await order({ sku: "consulting-hour", quantity: 2, details: { topic: "إقرار الزكاة", preferredTimes: ["الأحد 10 صباحاً"] } })).json().order;
      expect(c.amount).toBe(115000);
      await pay(`addon:${s.tenantId}:${c.id}`, 115000, `c_${c.id}`);
      expect((await app.inject({ method: "GET", url: "/v1/ops/addons?product=consulting", headers: { authorization: "Bearer wrong" } })).statusCode).toBe(401);
      const ops = { authorization: `Bearer ${OPS_TOKEN}` };
      const queue = (await app.inject({ method: "GET", url: "/v1/ops/addons?product=consulting", headers: ops })).json().items;
      expect(queue.map((o: { id: string }) => o.id)).toContain(c.id);
      const patched = await app.inject({ method: "PATCH", url: `/v1/ops/addons/${c.id}`, headers: ops, payload: { status: "SCHEDULED", opsNote: "الأحد 10:00 عبر Teams" } });
      expect(patched.json()).toMatchObject({ status: "SCHEDULED", opsNote: "الأحد 10:00 عبر Teams" });
      const mine = (await app.inject({ method: "GET", url: "/v1/addons/orders", headers: auth(s.accessToken) })).json().items;
      expect(mine.find((o: { id: string }) => o.id === c.id)).toMatchObject({ status: "SCHEDULED", opsNote: "الأحد 10:00 عبر Teams" });
      expect(mine.find((o: { id: string }) => o.id === rep.id)).toMatchObject({ hasResult: true });
      expect(mine[0].result).toBeUndefined();
    });

    it("activates subscriptions only for the exact plan price", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const post = (amount: number, id: string) => app.inject({
        method: "POST", url: "/v1/webhooks/payments", headers: { "content-type": "application/json" },
        payload: JSON.stringify({ secret_token: WEBHOOK_SECRET, data: { id, amount, status: "paid", metadata: { reference: `sub:${s.tenantId}:PROFESSIONAL` } } }),
      });
      expect((await post(100, `p_low_${s.tenantId}`)).json()).toMatchObject({ ignored: true, reason: "amount_mismatch" });
      expect((await post(114885, `p_ok_${s.tenantId}`)).json()).toEqual({ ok: true });
      const me = (await app.inject({ method: "GET", url: "/v1/auth/me", headers: auth(s.accessToken) })).json();
      expect(me.subscription).toMatchObject({ planId: "PROFESSIONAL", status: "ACTIVE" });
    });

    it("blocks issuance after the trial expires", async () => {
      let now = new Date();
      const { app, store } = await setup(() => now);
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      now = new Date(now.getTime() + 15 * 86_400_000);
      const res = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: simplified });
      expect([401, 402]).toContain(res.statusCode); // token may also have expired
    });

    it("sets security headers and rejects malformed JSON", async () => {
      const { app } = await setup();
      const res = await app.inject({ method: "POST", url: "/v1/auth/login", headers: { "content-type": "application/json" }, payload: "{bad" });
      expect(res.statusCode).toBe(400);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["strict-transport-security"]).toBeDefined();
    });

    it("computes GOSI via the tools endpoint", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const res = await app.inject({ method: "POST", url: "/v1/tools/gosi", headers: auth(s.accessToken), payload: { nationality: "SAUDI", basicWage: "8000", housingAllowance: "2000" } });
      expect(res.json()).toMatchObject({ employerTotal: 117500, employeeTotal: 97500 });
    });
  });
}
