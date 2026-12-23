import { afterAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@autocomply/db";
import { PrismaModulesStore } from "../src/store/modules-prisma.js";
import { PrismaStore } from "../src/store/prisma.js";
import { modulesSuite } from "./modules-suite.js";
import { apiSuite } from "./suite.js";

/**
 * Same suite against PostgreSQL with RLS. Requires TEST_DATABASE_URL_OWNER (BYPASSRLS role) and
 * TEST_DATABASE_URL_APP (autocomply_app). Skipped when not configured.
 */
const ownerUrl = process.env.TEST_DATABASE_URL_OWNER;
const appUrl = process.env.TEST_DATABASE_URL_APP;

if (ownerUrl && appUrl) {
  const system = createPrismaClient(ownerUrl);
  const app = createPrismaClient(appUrl);
  afterAll(async () => { await system.$disconnect(); await app.$disconnect(); });
  const make = () => ({ store: new PrismaStore(system, app), modules: new PrismaModulesStore(system, app) });
  apiSuite("postgres + RLS", make);
  modulesSuite("postgres + RLS", make);

  describe("invoice retention guard (postgres)", () => {
    it("refuses to delete invoices younger than 7 years or change final XML", async () => {
      const inv = await system.invoice.findFirst({ where: { status: { in: ["REPORTED", "CLEARED"] } }, select: { id: true } });
      expect(inv).not.toBeNull();
      await expect(system.$executeRaw`DELETE FROM invoices WHERE id = ${inv!.id}::uuid`).rejects.toThrow(/must be kept until/);
      await expect(system.$executeRaw`UPDATE invoices SET xml = 'x' WHERE id = ${inv!.id}::uuid`).rejects.toThrow(/XML cannot change/);
      // Other fields (payments, archive markers) still update. / بقية الحقول قابلة للتحديث.
      await expect(system.$executeRaw`UPDATE invoices SET "amountPaid" = "amountPaid" WHERE id = ${inv!.id}::uuid`).resolves.toBe(1);
    });
  });
} else {
  describe.skip("API (postgres + RLS)", () => {});
}
