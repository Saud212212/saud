/**
 * DEV ONLY: attach the self-signed TEST certificate to a tenant's EGS so invoices can be signed
 * locally (with ZATCA_OFFLINE=true). Usage: pnpm --filter @autocomply/api dev:onboard <vatNumber>
 * للتطوير فقط: ربط شهادة اختبار بوحدة الفوترة.
 */
import { createPrismaClient } from "@autocomply/db";
import { loadConfig } from "../src/config.js";
import { encryptSecret } from "../src/crypto.js";
import { PrismaModulesStore } from "../src/store/modules-prisma.js";
import { PrismaStore } from "../src/store/prisma.js";
import { TEST_CERTIFICATE_PEM, TEST_PRIVATE_KEY_PEM } from "../../../packages/zatca/test/fixtures/test-egs.js";

const config = loadConfig();
if (config.NODE_ENV === "production") throw new Error("Refusing to run in production");
const vat = process.argv[2];
if (!vat) throw new Error("usage: dev-onboard <vatNumber>");
const system = createPrismaClient(config.DATABASE_URL_SYSTEM);
const tenant = await system.tenant.findUnique({ where: { vatNumber: vat } });
if (!tenant) throw new Error("tenant not found");
const appDb = createPrismaClient(config.DATABASE_URL_APP);
const store = new PrismaStore(system, appDb);
const egs = await store.upsertEgs(tenant.id, {
  name: "Main", environment: "sandbox", status: "COMPLIANCE", certificate: TEST_CERTIFICATE_PEM,
  privateKeyEnc: encryptSecret(TEST_PRIVATE_KEY_PEM, config.SECRETS_KEY), csidSecretEnc: encryptSecret("dev", config.SECRETS_KEY),
});
// Lets "activate production" run offline too (samples pass, certificate reused). / للتفعيل دون اتصال.
await new PrismaModulesStore(system, appDb).setComplianceRequestId(tenant.id, egs.id, "dev-compliance-request");
console.log(`EGS ${egs.id} onboarded with TEST certificate for ${vat}`);
process.exit(0);
