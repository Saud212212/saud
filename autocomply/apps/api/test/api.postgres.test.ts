import { afterAll, describe } from "vitest";
import { createPrismaClient } from "@autocomply/db";
import { PrismaStore } from "../src/store/prisma.js";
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
  apiSuite("postgres + RLS", () => new PrismaStore(system, app));
} else {
  describe.skip("API (postgres + RLS)", () => {});
}
