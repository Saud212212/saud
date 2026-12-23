import { OpenAiCompatibleModel, TesseractCliEngine } from "@autocomply/ai";
import { createPrismaClient } from "@autocomply/db";
import { ZatcaClient } from "@autocomply/zatca";
import { buildApp } from "./app.js";
import { licensed, loadConfig, paymentProviders } from "./config.js";
import { DisabledPayments } from "./services/onprem.js";
import { ActivationService } from "./services/activation.js";
import { EgsOnboardingService, OpenSslCsrGenerator } from "./services/egs-onboarding.js";
import { PrismaModulesStore } from "./store/modules-prisma.js";
import { LiveZatcaSubmitter, OfflineZatcaSubmitter } from "./services/zatca-submitter.js";
import { PrismaStore } from "./store/prisma.js";

/** Production entrypoint. / نقطة تشغيل الخادم. */
const config = loadConfig();
const system = createPrismaClient(config.DATABASE_URL_SYSTEM);
const appDb = createPrismaClient(config.DATABASE_URL_APP);
const store = licensed(new PrismaStore(system, appDb), config);
const modules = new PrismaModulesStore(system, appDb);

const gateways = paymentProviders(config);
const app = await buildApp({
  store,
  modules,
  activation: new ActivationService(store, modules, config.ZATCA_OFFLINE
    // Dev only: samples "pass" and the compliance certificate is reused. / للتطوير فقط.
    ? { complianceCheck: async () => ({ httpStatus: 200, status: "PASS", warnings: [], errors: [] }), requestProductionCsid: async (_env, csid) => csid }
    : {
        complianceCheck: (env, csid, p) => new ZatcaClient(env).complianceCheck(csid, p),
        requestProductionCsid: (env, csid) => new ZatcaClient(env).requestProductionCsid(csid),
      }, config.SECRETS_KEY),
  ...(config.TESSERACT_BIN ? { ocr: new TesseractCliEngine(config.TESSERACT_BIN) } : {}),
  chatModel: config.LLM_API_KEY ? new OpenAiCompatibleModel(config.LLM_API_KEY, config.LLM_MODEL, config.LLM_BASE_URL) : null,
  payments: gateways[0] ?? new DisabledPayments(),
  extraPaymentProviders: gateways.slice(1),
  submitter: config.ZATCA_OFFLINE ? new OfflineZatcaSubmitter() : new LiveZatcaSubmitter(),
  onboarding: new EgsOnboardingService(store, new OpenSslCsrGenerator(), {
    requestComplianceCsid: (env, csr, otp) => new ZatcaClient(env).requestComplianceCsid(csr, otp),
  }, config.SECRETS_KEY, (tid, egsId, requestId) => modules.setComplianceRequestId(tid, egsId, requestId)),
  jwtSecret: config.JWT_SECRET,
  secretsKey: config.SECRETS_KEY,
  corsOrigins: config.CORS_ORIGINS.split(",").map((s) => s.trim()),
  publicAppUrl: config.PUBLIC_APP_URL,
  publicApiUrl: config.PUBLIC_API_URL,
  ...(config.OPS_API_TOKEN ? { opsApiToken: config.OPS_API_TOKEN } : {}),
  ...(config.BRAND_NAME ? { brandName: config.BRAND_NAME } : {}),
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
