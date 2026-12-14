import { afterAll, describe } from "vitest";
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
} else {
  describe.skip("API (postgres + RLS)", () => {});
}
