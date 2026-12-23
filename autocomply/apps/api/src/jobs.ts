import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { archiveKey, type InvoiceArchive } from "./services/archive.js";
import type { InsightsService } from "./services/insights.js";
import { digestAlerts, type Notifier } from "./services/notifier.js";
import type { ReportingRetryService } from "./services/retry.js";
import type { ModulesStore } from "./store/modules-types.js";

/**
 * Background jobs on BullMQ/Redis:
 *  - zatca-retry: every 5 minutes, re-submit PENDING_RETRY invoices (24h reporting window);
 *  - daily-alerts: every morning (Riyadh), send each tenant's alert digest to its webhook;
 *  - invoice-archive: every 15 minutes, copy cleared/reported XML to the write-once archive.
 * المهام الخلفية: إعادة إرسال الفواتير كل 5 دقائق، وملخص التنبيهات اليومي صباحاً.
 */
export const QUEUE_NAME = "autocomply-jobs";

export interface JobDeps {
  retry: ReportingRetryService;
  insights: InsightsService;
  modules: ModulesStore;
  notifier: Notifier;
  /** Write-once archive; without one, invoices stay only in the database. */
  archive?: InvoiceArchive;
  now?: () => Date;
  log?: (msg: string, data?: unknown) => void;
}

/** Job bodies, callable directly (tests) or from the worker. / تنفيذ المهام مباشرة أو من العامل. */
export function jobHandlers(d: JobDeps) {
  const now = d.now ?? (() => new Date());
  const log = d.log ?? (() => {});
  return {
    async zatcaRetry() {
      const r = await d.retry.runOnce(now());
      if (r.attempted) log("zatca-retry", r);
      return r;
    },
    async dailyAlerts() {
      let sent = 0;
      let failed = 0;
      for (const tenantId of await d.modules.listTenantIds()) {
        const settings = await d.modules.getSettings(tenantId);
        if (!settings.alertWebhookUrl) continue;
        const alerts = digestAlerts(await d.insights.alerts(tenantId, now()));
        if (!alerts.length) continue;
        try {
          await d.notifier.send(tenantId, settings.alertWebhookUrl, alerts);
          sent++;
        } catch (e) {
          failed++;
          log("daily-alerts failed", { tenantId, error: e instanceof Error ? e.message : String(e) });
        }
      }
      return { sent, failed };
    },
    /** Archive in batches; a failed file is retried on the next run. / الأرشفة على دفعات. */
    async invoiceArchive(maxBatches = 20) {
      if (!d.archive) return { archived: 0, failed: 0 };
      let archived = 0;
      let failed = 0;
      for (let b = 0; b < maxBatches; b++) {
        const batch = await d.modules.listUnarchivedInvoices(100);
        if (!batch.length) break;
        let progressed = false;
        for (const inv of batch) {
          const key = archiveKey(inv);
          try {
            await d.archive.put(key, inv.xml, "application/xml");
            await d.modules.markInvoiceArchived(inv.id, key, now());
            archived++;
            progressed = true;
          } catch (e) {
            failed++;
            log("invoice-archive failed", { invoiceId: inv.id, error: e instanceof Error ? e.message : String(e) });
          }
        }
        if (!progressed) break; // storage is down: stop until the next run
      }
      if (archived || failed) log("invoice-archive", { archived, failed });
      return { archived, failed };
    },
  };
}

export async function scheduleJobs(connection: ConnectionOptions) {
  const queue = new Queue(QUEUE_NAME, { connection });
  await queue.upsertJobScheduler("zatca-retry", { every: 5 * 60_000 }, { name: "zatca-retry" });
  // 06:30 Riyadh = 03:30 UTC. / السادسة والنصف صباحاً بتوقيت الرياض.
  await queue.upsertJobScheduler("invoice-archive", { every: 15 * 60_000 }, { name: "invoice-archive" });
  await queue.upsertJobScheduler("daily-alerts", { pattern: "30 3 * * *", tz: "UTC" }, { name: "daily-alerts" });
  return queue;
}

export function startWorker(connection: ConnectionOptions, d: JobDeps) {
  const h = jobHandlers(d);
  return new Worker(QUEUE_NAME, async (job) => {
    if (job.name === "zatca-retry") return h.zatcaRetry();
    if (job.name === "daily-alerts") return h.dailyAlerts();
    if (job.name === "invoice-archive") return h.invoiceArchive();
    throw new Error(`Unknown job ${job.name}`);
  }, { connection, concurrency: 1 });
}
