import { decryptSecret } from "../crypto.js";
import type { ModulesStore } from "../store/modules-types.js";
import type { InvoiceStatus } from "../store/types.js";
import type { ZatcaSubmitter } from "./zatca-submitter.js";

/**
 * Re-submits invoices that could not reach ZATCA (status PENDING_RETRY) with exponential
 * back-off. Simplified invoices must be reported within 24 hours of issuance, so this runs every
 * few minutes from the worker; invoices still unreported after 20 hours raise an alert.
 * إعادة إرسال الفواتير المعلّقة للهيئة بتأخير متزايد ضمن مهلة الـ24 ساعة.
 */
export interface RetryReport {
  attempted: number;
  reported: number;
  rejected: number;
  stillPending: number;
}

export class ReportingRetryService {
  constructor(private readonly modules: ModulesStore, private readonly submitter: ZatcaSubmitter, private readonly secretsKey: string) {}

  async runOnce(now: Date, batch = 50): Promise<RetryReport> {
    const due = await this.modules.listInvoicesDueForRetry(now, batch);
    const report: RetryReport = { attempted: 0, reported: 0, rejected: 0, stillPending: 0 };
    for (const { tenantId, invoiceId } of due) {
      const sub = await this.modules.getSubmission(tenantId, invoiceId);
      if (!sub || sub.status !== "PENDING_RETRY" || !sub.egs.csidSecretEnc) continue;
      report.attempted++;
      let status: InvoiceStatus = "PENDING_RETRY";
      let response: unknown;
      let cleared: string | undefined;
      try {
        const res = await this.submitter.submit(sub.egs, decryptSecret(sub.egs.csidSecretEnc, this.secretsKey), sub.profile === "standard" ? "clear" : "report", {
          invoiceHash: sub.invoiceHash, uuid: sub.uuid, xml: sub.xml,
        });
        response = res;
        status = res.errors.length > 0 || res.httpStatus === 400 ? "REJECTED" : sub.profile === "standard" ? "CLEARED" : "REPORTED";
        if (res.clearedInvoice) cleared = Buffer.from(res.clearedInvoice, "base64").toString("utf8");
      } catch (e) {
        response = { error: e instanceof Error ? e.message : "submission failed", attempt: sub.retryCount + 1 };
      }
      await this.modules.recordRetry(tenantId, invoiceId, status, response, now, cleared);
      if (status === "REJECTED") report.rejected++;
      else if (status === "PENDING_RETRY") report.stillPending++;
      else report.reported++;
    }
    return report;
  }
}
