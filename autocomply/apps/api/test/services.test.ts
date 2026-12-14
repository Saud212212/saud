import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Queue, QueueEvents } from "bullmq";
import { fromSar } from "@autocomply/compliance-core";
import { readQr, type Csid, type SubmissionResult } from "@autocomply/zatca";
import { QUEUE_NAME, jobHandlers, startWorker } from "../src/jobs.js";
import { ActivationService } from "../src/services/activation.js";
import { parseStatementCsv } from "../src/services/banking.js";
import { InsightsService } from "../src/services/insights.js";
import { isSafeWebhookUrl, WebhookNotifier, type Notifier } from "../src/services/notifier.js";
import { ReportingRetryService } from "../src/services/retry.js";
import { MemoryStore } from "../src/store/memory.js";
import { MemoryModulesStore } from "../src/store/modules-memory.js";
import { FakeSubmitter, makeApp, onboardTestEgs, SECRETS_KEY, signupBody } from "./harness.js";

const d = (s: string) => new Date(`${s}T06:00:00Z`);

async function tenantWithInvoice(failFirst: boolean) {
  const store = new MemoryStore();
  const modules = new MemoryModulesStore(store);
  const { app, submitter } = await makeApp(store, undefined, modules);
  const s = (await app.inject({ method: "POST", url: "/v1/auth/signup", payload: signupBody() })).json() as { accessToken: string; tenantId: string };
  await onboardTestEgs(store, s.tenantId);
  submitter.fail = failFirst;
  const inv = (await app.inject({ method: "POST", url: "/v1/invoices", headers: { authorization: `Bearer ${s.accessToken}` }, payload: { profile: "simplified", lines: [{ name: "x", quantity: 1, unitPrice: "10.00" }] } })).json();
  return { store, modules, submitter, tenantId: s.tenantId, inv };
}

describe("ZATCA retry worker", () => {
  it("re-submits pending invoices with back-off until reported", async () => {
    const { store, modules, inv } = await tenantWithInvoice(true);
    expect(inv.status).toBe("PENDING_RETRY");
    const down = new FakeSubmitter();
    down.fail = true;
    const issued = new Date(inv.issuedAt);
    const t0 = new Date(issued.getTime() + 30_000);
    // Back-off not elapsed yet (1 minute after issuance). / لم تنقضِ مهلة الانتظار.
    expect((await new ReportingRetryService(modules, down, SECRETS_KEY).runOnce(t0)).attempted).toBe(0);
    const t1 = new Date(issued.getTime() + 61_000);
    expect(await new ReportingRetryService(modules, down, SECRETS_KEY).runOnce(t1)).toMatchObject({ attempted: 1, stillPending: 1 });
    // Next attempt waits 2 minutes after the last one. / المحاولة التالية بعد دقيقتين.
    expect((await new ReportingRetryService(modules, down, SECRETS_KEY).runOnce(new Date(t1.getTime() + 60_000))).attempted).toBe(0);
    const up = new FakeSubmitter();
    expect(await new ReportingRetryService(modules, up, SECRETS_KEY).runOnce(new Date(t1.getTime() + 121_000))).toMatchObject({ attempted: 1, reported: 1 });
    expect(up.calls).toEqual([{ mode: "report", uuid: inv.uuid }]);
    expect((await store.getInvoice((await modules.listTenantIds())[0]!, inv.id))?.status).toBe("REPORTED");
  });

  it("marks rejected invoices", async () => {
    const { modules, store, tenantId, inv } = await tenantWithInvoice(true);
    const rej = new FakeSubmitter();
    rej.reject = true;
    expect((await new ReportingRetryService(modules, rej, SECRETS_KEY).runOnce(new Date(Date.now() + 120_000))).rejected).toBe(1);
    expect((await store.getInvoice(tenantId, inv.id))?.status).toBe("REJECTED");
  });
});

describe("production activation", () => {
  const setup = async (failKind?: string) => {
    const { store, modules, tenantId } = await tenantWithInvoice(false);
    const egs = (await store.getActiveEgs(tenantId))!;
    await modules.setComplianceRequestId(tenantId, egs.id, "req-123");
    const sent: string[] = [];
    let prodCalledWith: Csid | null = null;
    const api = {
      complianceCheck: async (_env: unknown, _csid: Csid, p: { xml: string }): Promise<SubmissionResult> => {
        const kind = /<cbc:InvoiceTypeCode name="(\d+)">(\d+)</.exec(p.xml);
        sent.push(`${kind?.[1]}:${kind?.[2]}`);
        const fail = failKind && p.xml.includes(failKind);
        return { httpStatus: fail ? 400 : 200, status: fail ? "NOT_PASS" : "PASS", warnings: [], errors: fail ? [{ type: "ERROR", code: "BR-01", category: "x", message: "bad", status: "ERROR" }] : [] };
      },
      requestProductionCsid: async (_env: unknown, c: Csid) => { prodCalledWith = c; return { requestId: "prod", binarySecurityToken: Buffer.from("PRODCERT").toString("base64"), secret: "prod-secret" }; },
    };
    return { store, modules, tenantId, sent, api, prod: () => prodCalledWith };
  };

  it("sends one sample of each document type, then switches to the production CSID", async () => {
    const { store, modules, tenantId, sent, api, prod } = await setup();
    const r = await new ActivationService(store, modules, api, SECRETS_KEY).activate(tenantId, ["standard", "simplified"], new Date());
    expect(r.activated).toBe(true);
    expect(sent).toEqual(["0100000:388", "0100000:381", "0100000:383", "0200000:388", "0200000:381", "0200000:383"]);
    expect(prod()?.requestId).toBe("req-123");
    expect(r.egs).toMatchObject({ status: "ACTIVE", certificate: "PRODCERT" });
  });

  it("stays in compliance when a sample fails", async () => {
    const { store, modules, tenantId, api, prod } = await setup(">383<");
    const r = await new ActivationService(store, modules, api, SECRETS_KEY).activate(tenantId, ["simplified"], new Date());
    expect(r.activated).toBe(false);
    expect(r.samples.filter((s) => !s.passed).map((s) => s.kind)).toEqual(["debit_note"]);
    expect(prod()).toBeNull();
    expect((await store.getActiveEgs(tenantId))?.status).toBe("COMPLIANCE");
  });
});

describe("alerts, health and daily digest", () => {
  it("raises deadline, licence, iqama, salary and invoicing alerts on a fixed date", async () => {
    const store = new MemoryStore();
    const modules = new MemoryModulesStore(store);
    const { tenantId } = await store.createTenantWithOwner({
      tenant: { legalNameAr: "منشأة", vatNumber: "310000000000003", crNumber: null, address: { street: "s", buildingNumber: "1234", citySubdivision: "d", city: "Riyadh", postalZone: "12345" } },
      user: { email: "a@b.c", passwordHash: "x", fullName: "x" }, subscription: { planId: "PROFESSIONAL", status: "ACTIVE", currentPeriodEnd: d("2027-12-31") }, initialInvoiceHash: "h",
    });
    await modules.createEmployee(tenantId, {
      fullName: "Ravi", nationality: "NON_SAUDI", nationalId: "2123456789", gosiNumber: null, basicWage: fromSar(4000), housingAllowance: 0, otherAllowances: 0,
      iban: null, jobTitle: null, hireDate: d("2024-01-01"), iqamaExpiry: d("2026-12-20"), workPermitExpiry: null, contractEndDate: null, terminatedAt: null,
      gosiRegisteredWage: null, gosiFirstRegisteredAt: null, gosiHadPriorContribution: false, gccNational: false, disabled: false, ftePct: 100,
    });
    await modules.createLicense(tenantId, { type: "COMMERCIAL_REGISTRATION", name: "CR", number: null, issuer: null, expiresAt: d("2026-12-01"), notes: null });
    const svc = new InsightsService(store, modules);
    const now = d("2026-12-14");
    const alerts = await svc.alerts(tenantId, now);
    const codes = alerts.map((a) => a.code);
    expect(codes).toEqual(expect.arrayContaining(["LICENSE_EXPIRED", "LICENSE_EXPIRING", "EGS_NOT_ONBOARDED", "SALARY_LATE", "GOSI_PAYMENT_DUE"]));
    expect(alerts.find((a) => a.code === "LICENSE_EXPIRING")).toMatchObject({ daysLeft: 6, link: "/hr", severity: "HIGH" });
    expect(alerts.find((a) => a.code === "GOSI_PAYMENT_DUE")).toMatchObject({ dueDate: "2026-12-15", daysLeft: 1, remindToday: true });
    expect(alerts.find((a) => a.code === "SALARY_LATE")?.titleAr).toContain("2026-11");
    expect(alerts[0]!.severity).toBe("HIGH");
    const snap = await svc.snapshot(tenantId, now);
    const health = svc.health(snap, alerts, now);
    // The expat has no wage registered at GOSI → flagged too. / غير مسجّل في التأمينات.
    expect(health.findings.map((f) => f.code)).toEqual(["EGS_NOT_ONBOARDED", "EXPIRED_LICENSES", "SALARY_LATE", "GOSI_WAGE_MISMATCH"]);
    expect(health.score).toBe(55);

    // Daily digest goes to the tenant's webhook. / الملخص اليومي.
    await modules.updateSettings(tenantId, { alertWebhookUrl: "https://hooks.example.com/x" });
    const sentTo: { target: string; n: number }[] = [];
    const notifier: Notifier = { send: async (_t, target, a) => { sentTo.push({ target, n: a.length }); } };
    const h = jobHandlers({ retry: new ReportingRetryService(modules, new FakeSubmitter(), SECRETS_KEY), insights: svc, modules, notifier, now: () => now });
    expect(await h.dailyAlerts()).toEqual({ sent: 1, failed: 0 });
    expect(sentTo[0]!.target).toBe("https://hooks.example.com/x");
    expect(sentTo[0]!.n).toBeGreaterThan(2);
  });
});

describe("webhook notifier", () => {
  it("rejects private and non-https targets, including DNS names resolving inside", async () => {
    for (const u of ["http://example.com", "https://localhost/x", "https://10.0.0.5/x", "https://192.168.1.1", "https://169.254.169.254/latest", "https://[::1]/", "https://user:pw@example.com"]) {
      expect(isSafeWebhookUrl(u)).toBe(false);
    }
    expect(isSafeWebhookUrl("https://hooks.slack.com/services/x")).toBe(true);
    const fetchCalls: string[] = [];
    const n = new WebhookNotifier(async (url) => { fetchCalls.push(url); return { status: 200 }; }, async () => [{ address: "10.1.2.3", family: 4 }]);
    await expect(n.send("t", "https://internal.example.com/x", [])).rejects.toThrow(/private/);
    const ok = new WebhookNotifier(async (url) => { fetchCalls.push(url); return { status: 204 }; }, async () => [{ address: "93.184.216.34", family: 4 }]);
    await ok.send("t", "https://hooks.example.com/x", []);
    expect(fetchCalls).toEqual(["https://hooks.example.com/x"]);
  });
});

describe("bank statement parser", () => {
  it("reads English amount columns, parentheses negatives and Arabic digits", () => {
    const rows = parseStatementCsv("Date,Description,Amount,Reference\n2026-12-01,Salary batch,\"(1,250.00)\",R1\n٠٢/١٢/٢٠٢٦,\"Payment, INV-1\",500,R2\n");
    expect(rows.map((r) => [r.bookedAt.toISOString().slice(0, 10), r.amount, r.description])).toEqual([["2026-12-01", -125000, "Salary batch"], ["2026-12-02", 50000, "Payment, INV-1"]]);
    expect(new Set(rows.map((r) => r.externalId)).size).toBe(2);
    expect(() => parseStatementCsv("Date,Description,Amount\nnot-a-date,x,1\n")).toThrow(/line 2/);
  });
});

const hasRedis = (() => { try { execFileSync("redis-server", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();

describe.skipIf(!hasRedis)("BullMQ worker on a real Redis", () => {
  let redis: ChildProcess;
  const port = 6390 + Math.floor(Math.random() * 100);
  beforeAll(async () => {
    redis = spawn("redis-server", ["--port", String(port), "--save", "", "--appendonly", "no"], { stdio: "ignore" });
    await new Promise((r) => setTimeout(r, 400));
  });
  afterAll(() => { redis.kill(); });

  it("processes a zatca-retry job end to end", async () => {
    const { modules, inv, store, tenantId } = await tenantWithInvoice(true);
    const connection = { host: "127.0.0.1", port };
    const worker = startWorker(connection, { retry: new ReportingRetryService(modules, new FakeSubmitter(), SECRETS_KEY), insights: new InsightsService(store, modules), modules, notifier: { send: async () => {} }, now: () => new Date(Date.now() + 120_000) });
    const queue = new Queue(QUEUE_NAME, { connection });
    const events = new QueueEvents(QUEUE_NAME, { connection });
    await events.waitUntilReady();
    const job = await queue.add("zatca-retry", {});
    const result = await job.waitUntilFinished(events, 10_000);
    expect(result).toMatchObject({ attempted: 1, reported: 1 });
    expect((await store.getInvoice(tenantId, inv.id))?.status).toBe("REPORTED");
    expect(readQr(inv.qr)[4]).toBe("11.50");
    await Promise.all([worker.close(), queue.close(), events.close()]);
  }, 20_000);
});
