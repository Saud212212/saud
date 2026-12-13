import { createPrismaClient } from "@autocomply/db";
import { MoyasarProvider } from "@autocomply/payments";
import { ZatcaClient } from "@autocomply/zatca";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { EgsOnboardingService, OpenSslCsrGenerator } from "./services/egs-onboarding.js";
import { LiveZatcaSubmitter, OfflineZatcaSubmitter } from "./services/zatca-submitter.js";
import { PrismaStore } from "./store/prisma.js";

/** Production entrypoint. / نقطة تشغيل الخادم. */
const config = loadConfig();
const system = createPrismaClient(config.DATABASE_URL_SYSTEM);
const appDb = createPrismaClient(config.DATABASE_URL_APP);
const store = new PrismaStore(system, appDb);

const app = await buildApp({
  store,
  payments: new MoyasarProvider(config.MOYASAR_SECRET_KEY, config.MOYASAR_WEBHOOK_SECRET),
  submitter: config.ZATCA_OFFLINE ? new OfflineZatcaSubmitter() : new LiveZatcaSubmitter(),
  onboarding: new EgsOnboardingService(store, new OpenSslCsrGenerator(), {
    requestComplianceCsid: (env, csr, otp) => new ZatcaClient(env).requestComplianceCsid(csr, otp),
  }, config.SECRETS_KEY),
  jwtSecret: config.JWT_SECRET,
  secretsKey: config.SECRETS_KEY,
  corsOrigins: config.CORS_ORIGINS.split(",").map((s) => s.trim()),
  publicAppUrl: config.PUBLIC_APP_URL,
  logger: true,
});

const shutdown = async () => {
  await app.close();
  await Promise.all([system.$disconnect(), appDb.$disconnect()]);
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port: config.PORT, host: "0.0.0.0" });
