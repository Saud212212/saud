import { createPrismaClient } from "@autocomply/db";
import { invoiceArchive, licensed, loadConfig } from "./config.js";
import { scheduleJobs, startWorker } from "./jobs.js";
import { InsightsService } from "./services/insights.js";
import { WebhookNotifier } from "./services/notifier.js";
import { ReportingRetryService } from "./services/retry.js";
import { LiveZatcaSubmitter, OfflineZatcaSubmitter } from "./services/zatca-submitter.js";
import { PrismaModulesStore } from "./store/modules-prisma.js";
import { PrismaStore } from "./store/prisma.js";

/** Worker entrypoint (run as a separate process). / نقطة تشغيل العامل الخلفي. */
const config = loadConfig();
const system = createPrismaClient(config.DATABASE_URL_SYSTEM);
const appDb = createPrismaClient(config.DATABASE_URL_APP);
const store = licensed(new PrismaStore(system, appDb), config);
const modules = new PrismaModulesStore(system, appDb);
const redis = new URL(config.REDIS_URL);
const connection = { host: redis.hostname, port: Number(redis.port || 6379), ...(redis.password ? { password: decodeURIComponent(redis.password) } : {}), ...(redis.protocol === "rediss:" ? { tls: {} } : {}) };

const archive = invoiceArchive(config);

await scheduleJobs(connection);
const worker = startWorker(connection, {
  retry: new ReportingRetryService(modules, config.ZATCA_OFFLINE ? new OfflineZatcaSubmitter() : new LiveZatcaSubmitter(), config.SECRETS_KEY),
  insights: new InsightsService(store, modules),
  modules,
  notifier: new WebhookNotifier(),
  ...(archive ? { archive } : {}),
  log: (msg, data) => console.log(JSON.stringify({ msg, data, at: new Date().toISOString() })),
});
console.log(JSON.stringify({ msg: "worker started", queue: "autocomply-jobs" }));

const shutdown = async () => {
  await worker.close();
  await Promise.all([system.$disconnect(), appDb.$disconnect()]);
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
