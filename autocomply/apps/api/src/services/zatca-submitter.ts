import { ZatcaClient, certificateBody, type SubmissionResult } from "@autocomply/zatca";
import type { EgsRecord } from "../store/types.js";

/**
 * Port for sending signed invoices to ZATCA (real client in prod, fake in tests).
 * منفذ إرسال الفواتير إلى الهيئة.
 */
export interface ZatcaSubmitter {
  submit(egs: EgsRecord, csidSecret: string, mode: "report" | "clear", p: { invoiceHash: string; uuid: string; xml: string }): Promise<SubmissionResult>;
}

export class LiveZatcaSubmitter implements ZatcaSubmitter {
  private readonly clients = new Map<string, ZatcaClient>();
  async submit(egs: EgsRecord, csidSecret: string, mode: "report" | "clear", p: { invoiceHash: string; uuid: string; xml: string }) {
    if (!egs.certificate) throw new Error("EGS has no CSID certificate");
    const client = this.clients.get(egs.environment) ?? new ZatcaClient(egs.environment);
    this.clients.set(egs.environment, client);
    // binarySecurityToken is base64 of the certificate's base64 body. / رمز الأمان الثنائي.
    const csid = { requestId: "", binarySecurityToken: Buffer.from(certificateBody(egs.certificate)).toString("base64"), secret: csidSecret };
    // Compliance-stage EGS units may only hit the compliance-check endpoint.
    if (egs.status === "COMPLIANCE") return client.complianceCheck(csid, p);
    return mode === "clear" ? client.clear(csid, p) : client.report(csid, p);
  }
}

/**
 * Development-only submitter: pretends ZATCA accepted the invoice and says so in a warning.
 * Never wired in production (config refuses ZATCA_OFFLINE there).
 * للتطوير فقط: لا يرسل شيئاً للهيئة.
 */
export class OfflineZatcaSubmitter implements ZatcaSubmitter {
  async submit(_egs: EgsRecord, _secret: string, mode: "report" | "clear") {
    return {
      httpStatus: 200,
      status: mode === "clear" ? "CLEARED" : "REPORTED",
      warnings: [{ type: "WARNING", code: "OFFLINE", category: "DEV", message: "Offline mode: not sent to ZATCA", status: "WARNING" }],
      errors: [],
    };
  }
}
