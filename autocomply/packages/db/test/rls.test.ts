import { afterAll, describe, expect, it } from "vitest";
import { createPrismaClient, withTenant } from "../src/index.js";

/**
 * Requires a migrated database. Set TEST_DATABASE_URL_OWNER and TEST_DATABASE_URL_APP
 * (app = non-owner role autocomply_app). Skipped otherwise.
 * اختبار عزل المنشآت على مستوى قاعدة البيانات.
 */
const ownerUrl = process.env.TEST_DATABASE_URL_OWNER;
const appUrl = process.env.TEST_DATABASE_URL_APP;

describe.skipIf(!ownerUrl || !appUrl)("row-level security", () => {
  const owner = createPrismaClient(ownerUrl ?? "");
  const app = createPrismaClient(appUrl ?? "");
  afterAll(async () => { await owner.$disconnect(); await app.$disconnect(); });

  const mk = (vat: string) =>
    owner.tenant.create({ data: { legalNameAr: `منشأة ${vat}`, vatNumber: vat, street: "s", buildingNumber: "1234", citySubdivision: "d", city: "Riyadh", postalZone: "12345" } });

  it("isolates tenants and blocks cross-tenant writes", async () => {
    const suffix = String(Date.now()).slice(-8);
    const a = await mk(`3000000${suffix}`.slice(0, 14) + "3");
    const b = await mk(`3100000${suffix}`.slice(0, 14) + "3");
    await withTenant(app, a.id, (tx) => tx.customer.create({ data: { tenantId: a.id, registrationName: "عميل A" } }));
    await withTenant(app, b.id, (tx) => tx.customer.create({ data: { tenantId: b.id, registrationName: "عميل B" } }));

    const seenByA = await withTenant(app, a.id, (tx) => tx.customer.findMany());
    expect(seenByA.map((c) => c.registrationName)).toEqual(["عميل A"]);

    await expect(withTenant(app, a.id, (tx) => tx.customer.create({ data: { tenantId: b.id, registrationName: "حقن" } }))).rejects.toThrow();
    // No tenant context at all -> nothing visible.
    expect(await app.customer.findMany()).toEqual([]);
  });

  it("makes the audit log append-only for the app role", async () => {
    const t = await mk(`32${String(Date.now()).slice(-12)}3`);
    const log = await withTenant(app, t.id, (tx) => tx.auditLog.create({ data: { tenantId: t.id, action: "test", entity: "x" } }));
    await expect(withTenant(app, t.id, (tx) => tx.auditLog.update({ where: { id: log.id }, data: { action: "tampered" } }))).rejects.toThrow();
  });
});
