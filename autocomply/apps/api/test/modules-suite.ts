import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";
import { buildQr, readQr } from "@autocomply/zatca";
import type { ModulesStore } from "../src/store/modules-types.js";
import type { Store } from "../src/store/types.js";
import { makeApp, onboardTestEgs, signupBody, WEBHOOK_SECRET } from "./harness.js";

const VALID_IBAN = "SA0380000000608010167519";
const today = () => new Date().toISOString().slice(0, 10);
const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Behavioural suite for the compliance modules, run against every store adapter.
 * اختبارات سلوكية لوحدات الامتثال على كل محوّلات التخزين.
 */
export function modulesSuite(name: string, makeStores: () => { store: Store; modules: ModulesStore }) {
  describe(`modules (${name})`, () => {
    const setup = async () => {
      const { store, modules } = makeStores();
      const ctx = await makeApp(store, undefined, modules);
      return { store, modules, ...ctx };
    };
    const auth = (t: string) => ({ authorization: `Bearer ${t}` });
    const signup = async (app: FastifyInstance, plan: "BASIC" | "PROFESSIONAL" | "ENTERPRISE" = "PROFESSIONAL") => {
      const body = signupBody();
      const res = await app.inject({ method: "POST", url: "/v1/auth/signup", payload: body });
      expect(res.statusCode).toBe(201);
      const s = res.json() as { accessToken: string; tenantId: string };
      if (plan !== "BASIC") {
        const paid = await app.inject({
          method: "POST", url: "/v1/webhooks/payments", headers: { "content-type": "application/json" },
          payload: JSON.stringify({ secret_token: WEBHOOK_SECRET, data: { id: `pay_${s.tenantId}`, amount: plan === "PROFESSIONAL" ? 114885 : 574885, status: "paid", metadata: { reference: `sub:${s.tenantId}:${plan}` } } }),
        });
        expect(paid.json()).toEqual({ ok: true });
      }
      return s;
    };
    const employee = (over: Record<string, unknown> = {}) => ({
      fullName: "خالد الحربي", nationality: "SAUDI", nationalId: "1012345678", basicWage: "8000", housingAllowance: "2000", iban: VALID_IBAN,
      hireDate: "2022-01-01", gosiRegisteredWage: "10000", ...over,
    });

    it("gates modules by plan", async () => {
      const { app } = await setup();
      const s = await signup(app, "BASIC");
      const r = await app.inject({ method: "GET", url: "/v1/hr/employees", headers: auth(s.accessToken) });
      expect(r.statusCode).toBe(402);
      expect(r.json()).toMatchObject({ error: "ENTITLEMENT_FEATURE", feature: "gosi" });
      expect((await app.inject({ method: "GET", url: "/v1/tax/vat-return", headers: auth(s.accessToken) })).statusCode).toBe(200);
      expect((await app.inject({ method: "GET", url: "/v1/licenses", headers: auth(s.accessToken) })).statusCode).toBe(200);
      expect((await app.inject({ method: "POST", url: "/v1/ai/chat", headers: auth(s.accessToken), payload: { question: "نسبة الضريبة" } })).statusCode).toBe(402);
    });

    it("manages employees, GOSI contributions and end-of-service", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const bad = await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee({ iban: "SA00", nationalId: "123" }) });
      expect(bad.statusCode).toBe(400);
      expect(bad.json().issues.map((i: { path: string }) => i.path).sort()).toEqual(["iban", "nationalId"]);
      const e1 = (await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee() })).json();
      await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee({ fullName: "Ravi Kumar", nationality: "NON_SAUDI", nationalId: "2123456789", basicWage: "4000", housingAllowance: "1000", gosiRegisteredWage: "4000" }) });
      const gosi = (await app.inject({ method: "GET", url: "/v1/hr/gosi", headers: auth(s.accessToken) })).json();
      // Saudi: employer 9% + 0.75% + 2% of 10,000 = 1,175; expat: 2% of 5,000 = 100.
      expect(gosi.employerTotal).toBe(117500 + 10000);
      expect(gosi.employeeTotal).toBe(97500);
      expect(gosi.mismatches).toEqual([expect.objectContaining({ kind: "UNDER_REGISTERED", paid: 500000, registered: 400000 })]);
      const file = await app.inject({ method: "GET", url: "/v1/hr/gosi/file", headers: auth(s.accessToken) });
      expect(file.headers["content-type"]).toContain("text/csv");
      expect(file.body).toContain("1175.00");
      const eos = (await app.inject({ method: "GET", url: `/v1/hr/employees/${e1.id}/end-of-service?asOf=2026-01-01`, headers: auth(s.accessToken) })).json();
      expect(eos.award).toBe(Math.round(1_000_000 * (eos.serviceDays / 365) * 0.5));
      const upd = await app.inject({ method: "PATCH", url: `/v1/hr/employees/${e1.id}`, headers: auth(s.accessToken), payload: { jobTitle: "محاسب" } });
      expect(upd.json()).toMatchObject({ jobTitle: "محاسب", housingAllowance: 200000, iban: VALID_IBAN }); // omitted fields untouched
    });

    it("runs payroll, blocks approval on bad bank data and exports the WPS file", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const e = (await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee({ iban: null }) })).json();
      const run = await app.inject({ method: "POST", url: "/v1/hr/payroll", headers: auth(s.accessToken), payload: { period: "2026-11", deductions: { [e.id]: "500" } } });
      expect(run.statusCode).toBe(201);
      expect(run.json().issues[0].issues).toEqual(["INVALID_IBAN"]);
      const id = run.json().run.id;
      expect((await app.inject({ method: "POST", url: "/v1/hr/payroll", headers: auth(s.accessToken), payload: { period: "2026-11" } })).statusCode).toBe(409);
      expect((await app.inject({ method: "POST", url: `/v1/hr/payroll/${id}/approve`, headers: auth(s.accessToken) })).json().error).toBe("PAYROLL_HAS_ISSUES");
      // Fix the IBAN and recreate the run for the next month. / تصحيح الآيبان.
      await app.inject({ method: "PATCH", url: `/v1/hr/employees/${e.id}`, headers: auth(s.accessToken), payload: { iban: VALID_IBAN } });
      const run2 = (await app.inject({ method: "POST", url: "/v1/hr/payroll", headers: auth(s.accessToken), payload: { period: "2026-12" } })).json();
      expect(run2.totals).toEqual({ gross: 1_000_000, net: 1_000_000 });
      expect((await app.inject({ method: "POST", url: `/v1/hr/payroll/${run2.run.id}/paid`, headers: auth(s.accessToken), payload: { paidAt: today() } })).statusCode).toBe(409);
      expect((await app.inject({ method: "POST", url: `/v1/hr/payroll/${run2.run.id}/approve`, headers: auth(s.accessToken) })).json().status).toBe("APPROVED");
      const wps = await app.inject({ method: "GET", url: `/v1/hr/payroll/${run2.run.id}/wps-file`, headers: auth(s.accessToken) });
      expect(wps.body.split("\r\n")[1]).toContain(`${VALID_IBAN},80,8000.00,2000.00,0.00,0.00,10000.00`);
      expect((await app.inject({ method: "POST", url: `/v1/hr/payroll/${run2.run.id}/paid`, headers: auth(s.accessToken), payload: { paidAt: today() } })).json().status).toBe("PAID");
    });

    it("computes Nitaqat with configured thresholds and simulates hires", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const unconfigured = (await app.inject({ method: "GET", url: "/v1/hr/nitaqat", headers: auth(s.accessToken) })).json();
      expect(unconfigured).toMatchObject({ band: null, thresholdsConfigured: false });
      await app.inject({ method: "PUT", url: "/v1/settings", headers: auth(s.accessToken), payload: { nitaqatThresholds: { LOW_GREEN: 10, MID_GREEN: 20, HIGH_GREEN: 30, PLATINUM: 40 } } });
      await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee() });
      await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee({ fullName: "سعد", nationalId: "1098765432", basicWage: "3000", housingAllowance: "500", gosiRegisteredWage: "3500" }) });
      for (let i = 0; i < 6; i++) await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee({ fullName: `Expat ${i}`, nationality: "NON_SAUDI", nationalId: `21234567${i}0`, gosiRegisteredWage: null }) });
      const st = (await app.inject({ method: "GET", url: "/v1/hr/nitaqat", headers: auth(s.accessToken) })).json();
      expect(st).toMatchObject({ weightedNationals: 1.5, ratePct: 20, band: "MID_GREEN", bandLabelAr: "أخضر متوسط" });
      expect(st.recommendations.map((r: { code: string }) => r.code)).toContain("RAISE_HALF_COUNT_WAGES");
      const sim = (await app.inject({ method: "POST", url: "/v1/hr/nitaqat/simulate", headers: auth(s.accessToken), payload: { hire: [{ national: true, gosiWage: "5000" }, { national: true, gosiWage: "5000" }] } })).json();
      expect(sim.after.band).toBe("HIGH_GREEN");
    });

    it("builds the VAT return from invoices and purchases, and reads supplier QR codes", async () => {
      const { app, store } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const inv = (await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: { profile: "simplified", lines: [{ name: "خدمة", quantity: 10, unitPrice: "100.00" }] } })).json();
      await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: { profile: "simplified", kind: "credit_note", billingReferenceId: inv.number, noteReason: "مرتجع", lines: [{ name: "خدمة", quantity: 1, unitPrice: "100.00" }] } });
      const p = await app.inject({ method: "POST", url: "/v1/tax/purchases", headers: auth(s.accessToken), payload: { supplierName: "مورد مسجل", supplierVatNumber: "310122393500003", issueDate: today(), netAmount: "400", vatAmount: "60" } });
      expect(p.json().deductible).toBe(true);
      expect((await app.inject({ method: "POST", url: "/v1/tax/purchases", headers: auth(s.accessToken), payload: { supplierName: "مورد غير مسجل", issueDate: today(), netAmount: "100", vatAmount: "15" } })).json().deductible).toBe(false);
      const r = (await app.inject({ method: "GET", url: "/v1/tax/vat-return", headers: auth(s.accessToken) })).json();
      const box = (n: number) => r.boxes.find((b: { box: number }) => b.box === n);
      expect(box(1)).toMatchObject({ amount: 100000, adjustment: -10000, vat: 13500 });
      expect(r).toMatchObject({ totalOutputVat: 13500, totalInputVat: 6000, netVatDue: 7500, nonDeductibleInputVat: 1500 });
      expect((await app.inject({ method: "GET", url: "/v1/tax/vat-return?corrections=6000", headers: auth(s.accessToken) })).json().error).toBe("CORRECTION_TOO_LARGE");
      const sim = (await app.inject({ method: "POST", url: "/v1/tax/vat-simulate", headers: auth(s.accessToken), payload: { salesChangePct: 100 } })).json();
      expect(sim.difference).toBe(13500);
      const qr = buildQr({ sellerName: "مؤسسة النور", vatNumber: "310122393500003", timestamp: "2026-11-20T10:00:00", totalWithVat: "1150.00", vatTotal: "150.00" });
      expect((await app.inject({ method: "POST", url: "/v1/tax/purchases/capture", headers: auth(s.accessToken), payload: { qr } })).json()).toMatchObject({ supplierVatNumber: "310122393500003", vatAmount: 15000, source: "QR" });
      expect((await app.inject({ method: "POST", url: "/v1/tax/purchases/capture", headers: auth(s.accessToken), payload: { imageBase64: Buffer.from("not an image at all, just text padding".repeat(5)).toString("base64"), mimeType: "image/png" } })).statusCode).toBe(503);
      const detail = (await app.inject({ method: "GET", url: `/v1/invoices/${inv.id}/detail`, headers: auth(s.accessToken) })).json();
      expect(detail.lines[0]).toMatchObject({ name: "خدمة", netAmount: 100000, vatAmount: 15000 });
      expect(detail.seller.vatNumber).toBe(readQr(inv.qr)[2]);
    });

    it("records withholding tax and estimates zakat", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const w = await app.inject({ method: "POST", url: "/v1/tax/wht", headers: auth(s.accessToken), payload: { payeeName: "Consulting GmbH", country: "FR", type: "TECHNICAL_CONSULTING", amount: "10000", paidAt: "2026-11-15" } });
      expect(w.json()).toMatchObject({ tax: 50000, rateBp: 500 });
      expect((await app.inject({ method: "POST", url: "/v1/tax/wht", headers: auth(s.accessToken), payload: { payeeName: "x", country: "SA", type: "RENT", amount: "1", paidAt: "2026-11-15" } })).statusCode).toBe(400);
      const m = (await app.inject({ method: "GET", url: "/v1/tax/wht?period=2026-11", headers: auth(s.accessToken) })).json();
      expect(m).toMatchObject({ totalTax: 50000, totalPaid: 1_000_000 });
      const z = (await app.inject({ method: "POST", url: "/v1/tax/zakat-estimate", headers: auth(s.accessToken), payload: { paidUpCapital: "1000000", retainedEarnings: "200000", statutoryReserves: "0", provisionsBeginningOfYear: "0", longTermLiabilities: "0", adjustedNetProfit: "300000", netFixedAssets: "500000", longTermInvestments: "0", accumulatedLosses: "0" } })).json();
      expect(z).toMatchObject({ zakatBase: 100_000_000, calendar: "GREGORIAN" });
      expect(z.zakat).toBe(Math.round(100_000_000 * 0.025 * 365 / 354));
    });

    it("tracks licences and employee iqamas", async () => {
      const { app } = await setup();
      const s = await signup(app);
      const l = await app.inject({ method: "POST", url: "/v1/licenses", headers: auth(s.accessToken), payload: { type: "COMMERCIAL_REGISTRATION", name: "السجل الرئيسي", number: "1010123456", expiresAt: daysFromNow(10) } });
      expect(l.statusCode).toBe(201);
      await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(s.accessToken), payload: employee({ fullName: "Ravi", nationality: "NON_SAUDI", nationalId: "2123456789", iqamaExpiry: daysFromNow(-2) }) });
      const r = (await app.inject({ method: "GET", url: "/v1/licenses", headers: auth(s.accessToken) })).json();
      expect(r.rows.map((x: { type: string; status: string }) => `${x.type}:${x.status}`)).toEqual(["IQAMA:EXPIRED", "COMMERCIAL_REGISTRATION:CRITICAL"]);
      expect(r).toMatchObject({ expired: 1, critical: 1 });
      const upd = await app.inject({ method: "PATCH", url: `/v1/licenses/${l.json().id}`, headers: auth(s.accessToken), payload: { expiresAt: daysFromNow(400) } });
      expect(upd.statusCode).toBe(200);
      expect((await app.inject({ method: "DELETE", url: `/v1/licenses/${l.json().id}`, headers: auth(s.accessToken) })).statusCode).toBe(204);
    });

    it("imports bank statements, reconciles payments and projects cash flow", async () => {
      const { app, store } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const inv = (await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: { profile: "simplified", lines: [{ name: "خدمة", quantity: 1, unitPrice: "100.00" }] } })).json();
      const csv = `التاريخ,البيان,مدين,دائن,المرجع\n${today()},تحويل من عميل ${inv.number},,115.00,TRX1\n${today()},رسوم بنكية,"1,000.50",,TRX2\n`;
      const imp = (await app.inject({ method: "POST", url: "/v1/banking/statements", headers: auth(s.accessToken), payload: { csv } })).json();
      expect(imp).toEqual({ rows: 2, inserted: 2, duplicates: 0 });
      expect((await app.inject({ method: "POST", url: "/v1/banking/statements", headers: auth(s.accessToken), payload: { csv } })).json().inserted).toBe(0);
      expect((await app.inject({ method: "POST", url: "/v1/banking/statements", headers: auth(s.accessToken), payload: { csv: "foo,bar\nhello,world\n" } })).json().error).toBe("STATEMENT_INVALID");
      const tx = (await app.inject({ method: "GET", url: "/v1/banking/transactions", headers: auth(s.accessToken) })).json().items;
      expect(tx.map((t: { amount: number }) => t.amount).sort((a: number, b: number) => a - b)).toEqual([-100050, 11500]);
      const rec = (await app.inject({ method: "POST", url: "/v1/banking/reconcile", headers: auth(s.accessToken) })).json();
      expect(rec).toMatchObject({ paymentsRecorded: 1, unmatched: 0 });
      expect(rec.matches[0]).toMatchObject({ invoiceId: inv.id, kind: "INVOICE_NUMBER", result: "PAID" });
      expect((await app.inject({ method: "GET", url: `/v1/invoices/${inv.id}`, headers: auth(s.accessToken) })).json().amountPaid).toBe(11500);
      expect((await app.inject({ method: "POST", url: "/v1/banking/reconcile", headers: auth(s.accessToken) })).json().paymentsRecorded).toBe(0);
      await app.inject({ method: "PUT", url: "/v1/settings", headers: auth(s.accessToken), payload: { bankOpeningBalance: "50000" } });
      const cf = (await app.inject({ method: "GET", url: "/v1/banking/cashflow", headers: auth(s.accessToken) })).json();
      expect(cf.weeks).toHaveLength(8);
      expect(cf.openingBalance).toBe(5_000_000);
      const ob = (await app.inject({ method: "GET", url: "/v1/banking/open-banking", headers: auth(s.accessToken) })).json();
      expect(ob.available).toBe(false);
      expect((await app.inject({ method: "POST", url: "/v1/banking/open-banking/consent", headers: auth(s.accessToken) })).statusCode).toBe(503);
    });

    it("answers from the knowledge base, lists insights and the compliance overview", async () => {
      const { app, store } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const chat = (await app.inject({ method: "POST", url: "/v1/ai/chat", headers: auth(s.accessToken), payload: { question: "متى موعد تقديم إقرار ضريبة القيمة المضافة؟" } })).json();
      expect(chat).toMatchObject({ grounded: true, model: null });
      expect(chat.sources[0].url).toContain("zatca.gov.sa");
      await app.inject({ method: "POST", url: "/v1/tax/purchases", headers: auth(s.accessToken), payload: { supplierName: "مورد غير مسجل", issueDate: today(), netAmount: "1000", vatAmount: "150" } });
      const ins = (await app.inject({ method: "GET", url: "/v1/ai/insights", headers: auth(s.accessToken) })).json();
      expect(ins.savings[0]).toMatchObject({ code: "RECOVER_INPUT_VAT", amount: 15000 });
      await app.inject({ method: "POST", url: "/v1/licenses", headers: auth(s.accessToken), payload: { type: "MUNICIPALITY", name: "رخصة بلدي", expiresAt: daysFromNow(-1) } });
      const ov = (await app.inject({ method: "GET", url: "/v1/compliance/overview", headers: auth(s.accessToken) })).json();
      expect(ov.alerts.map((a: { code: string }) => a.code)).toEqual(expect.arrayContaining(["LICENSE_EXPIRED", "EGS_NOT_ACTIVE"]));
      expect(ov.health.findings.map((f: { code: string }) => f.code)).toEqual(expect.arrayContaining(["EGS_NOT_ACTIVE", "EXPIRED_LICENSES"]));
      expect(ov.health.score).toBeLessThanOrEqual(80);
    });

    it("isolates tenants across every module", async () => {
      const { app } = await setup();
      const a = await signup(app);
      const b = await signup(app);
      const e = (await app.inject({ method: "POST", url: "/v1/hr/employees", headers: auth(a.accessToken), payload: employee() })).json();
      const l = (await app.inject({ method: "POST", url: "/v1/licenses", headers: auth(a.accessToken), payload: { type: "CHAMBER", name: "الغرفة", expiresAt: daysFromNow(100) } })).json();
      const p = (await app.inject({ method: "POST", url: "/v1/tax/purchases", headers: auth(a.accessToken), payload: { supplierName: "x", issueDate: today(), netAmount: "1", vatAmount: "0.15" } })).json();
      expect((await app.inject({ method: "PATCH", url: `/v1/hr/employees/${e.id}`, headers: auth(b.accessToken), payload: { jobTitle: "x" } })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: `/v1/hr/employees/${e.id}/end-of-service`, headers: auth(b.accessToken) })).statusCode).toBe(404);
      expect((await app.inject({ method: "DELETE", url: `/v1/licenses/${l.id}`, headers: auth(b.accessToken) })).statusCode).toBe(404);
      expect((await app.inject({ method: "DELETE", url: `/v1/tax/purchases/${p.id}`, headers: auth(b.accessToken) })).statusCode).toBe(404);
      expect((await app.inject({ method: "GET", url: "/v1/hr/employees", headers: auth(b.accessToken) })).json().items).toHaveLength(0);
      expect((await app.inject({ method: "GET", url: "/v1/licenses", headers: auth(b.accessToken) })).json().rows).toHaveLength(0);
    });

    it("lets POS/ERP systems issue invoices with scoped, revocable API keys (Enterprise)", async () => {
      const { app, store } = await setup();
      const pro = await signup(app);
      expect((await app.inject({ method: "POST", url: "/v1/api-keys", headers: auth(pro.accessToken), payload: { name: "POS" } })).statusCode).toBe(402);
      const ent = await signup(app, "ENTERPRISE");
      await onboardTestEgs(store, ent.tenantId);
      const created = await app.inject({ method: "POST", url: "/v1/api-keys", headers: auth(ent.accessToken), payload: { name: "نقطة البيع - الفرع الرئيسي" } });
      expect(created.statusCode).toBe(201);
      const { key, id } = created.json() as { key: string; id: string };
      expect(key).toMatch(/^ak_live_[A-Za-z0-9_-]{43}$/);
      const listed = (await app.inject({ method: "GET", url: "/v1/api-keys", headers: auth(ent.accessToken) })).json().items;
      expect(listed[0]).not.toHaveProperty("keyHash");
      expect(listed[0].prefix).toBe(key.slice(0, 14));
      const inv = await app.inject({ method: "POST", url: "/v1/invoices", headers: auth(key), payload: { profile: "simplified", lines: [{ name: "قهوة", quantity: 2, unitPrice: "12.00" }] } });
      expect(inv.statusCode).toBe(201);
      expect(inv.json()).toMatchObject({ status: "REPORTED", totalInclVat: 2760 });
      expect((await app.inject({ method: "GET", url: "/v1/hr/employees", headers: auth(key) })).json().error).toBe("API_KEY_SCOPE");
      expect((await app.inject({ method: "GET", url: "/v1/api-keys", headers: auth(key) })).statusCode).toBe(403);
      expect((await app.inject({ method: "GET", url: "/v1/invoices", headers: auth("ak_live_" + "x".repeat(43)) })).statusCode).toBe(401);
      expect((await app.inject({ method: "DELETE", url: `/v1/api-keys/${id}`, headers: auth(pro.accessToken) })).statusCode).toBe(402);
      expect((await app.inject({ method: "DELETE", url: `/v1/api-keys/${id}`, headers: auth(ent.accessToken) })).statusCode).toBe(204);
      expect((await app.inject({ method: "GET", url: "/v1/invoices", headers: auth(key) })).json().error).toBe("INVALID_API_KEY");
    });

    it("keeps the ICV/PIH chain intact under concurrent issuance", async () => {
      const { app, store } = await setup();
      const s = await signup(app);
      await onboardTestEgs(store, s.tenantId);
      const results = await Promise.all(Array.from({ length: 12 }, () =>
        app.inject({ method: "POST", url: "/v1/invoices", headers: auth(s.accessToken), payload: { profile: "simplified", lines: [{ name: "x", quantity: 1, unitPrice: "1.00" }] } })));
      expect(results.map((r) => r.statusCode)).toEqual(Array(12).fill(201));
      const icvs = results.map((r) => r.json().icv as number).sort((x, y) => x - y);
      expect(icvs).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
      // Every invoice embeds the hash of the invoice with the previous ICV. / كل فاتورة تحمل تجزئة سابقتها.
      const byIcv = new Map(results.map((r) => [r.json().icv as number, r.json() as { id: string; invoiceHash: string }]));
      for (let i = 2; i <= 12; i++) {
        const xml = (await app.inject({ method: "GET", url: `/v1/invoices/${byIcv.get(i)!.id}/xml`, headers: auth(s.accessToken) })).body;
        expect(xml).toContain(byIcv.get(i - 1)!.invoiceHash);
      }
    });
  });
}
