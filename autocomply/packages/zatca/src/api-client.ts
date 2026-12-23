import type { ZatcaEnvironment } from "./csr.js";

/**
 * Typed client for the ZATCA Fatoora e-invoicing gateway (API v2).
 * عميل واجهة برمجة منصة فاتورة.
 */
export const ZATCA_BASE_URLS: Record<ZatcaEnvironment, string> = {
  sandbox: "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal",
  simulation: "https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation",
  production: "https://gw-fatoora.zatca.gov.sa/e-invoicing/core",
};

export interface Csid {
  readonly requestId: string;
  /** Base64 of the certificate (binarySecurityToken). */
  readonly binarySecurityToken: string;
  readonly secret: string;
}

export interface ZatcaValidationMessage {
  readonly type: string;
  readonly code: string;
  readonly category: string;
  readonly message: string;
  readonly status: string;
}

export interface SubmissionResult {
  readonly httpStatus: number;
  /** REPORTED / CLEARED / NOT_REPORTED / NOT_CLEARED. */
  readonly status: string;
  readonly warnings: readonly ZatcaValidationMessage[];
  readonly errors: readonly ZatcaValidationMessage[];
  /** Base64 cleared XML (clearance only) — must replace the local copy. */
  readonly clearedInvoice?: string;
}

export interface SubmissionPayload {
  readonly invoiceHash: string;
  readonly uuid: string;
  /** Signed XML, will be base64-encoded. */
  readonly xml: string;
}

export class ZatcaApiError extends Error {
  constructor(public readonly httpStatus: number, public readonly body: unknown) {
    super(`ZATCA API error ${httpStatus}`);
    this.name = "ZatcaApiError";
  }
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

interface RawValidation {
  validationResults?: { warningMessages?: ZatcaValidationMessage[]; errorMessages?: ZatcaValidationMessage[] };
  reportingStatus?: string;
  clearanceStatus?: string;
  clearedInvoice?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Per-request timeout, so a hung gateway call cannot stall issuance or the retry worker. / مهلة الطلب. */
export const ZATCA_TIMEOUT_MS = 30_000;

export class ZatcaClient {
  private readonly baseUrl: string;
  constructor(env: ZatcaEnvironment, private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike, private readonly timeoutMs = ZATCA_TIMEOUT_MS) {
    this.baseUrl = ZATCA_BASE_URLS[env];
  }

  private async post(path: string, body: unknown, headers: Record<string, string>): Promise<{ status: number; data: unknown }> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "Accept-Version": "V2", "Accept-Language": "en", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  }

  private static basic(csid: Pick<Csid, "binarySecurityToken" | "secret">): string {
    return `Basic ${Buffer.from(`${csid.binarySecurityToken}:${csid.secret}`).toString("base64")}`;
  }

  private static toCsid(status: number, data: unknown): Csid {
    if (status !== 200 || !isObj(data) || typeof data.binarySecurityToken !== "string" || typeof data.secret !== "string") {
      throw new ZatcaApiError(status, data);
    }
    return { requestId: String(data.requestID ?? ""), binarySecurityToken: data.binarySecurityToken, secret: data.secret };
  }

  /** Step 1: exchange CSR + portal OTP for a compliance CSID. / الحصول على شهادة الامتثال. */
  async requestComplianceCsid(csrPem: string, otp: string): Promise<Csid> {
    const { status, data } = await this.post("/compliance", { csr: Buffer.from(csrPem).toString("base64") }, { OTP: otp });
    return ZatcaClient.toCsid(status, data);
  }

  /** Step 2: submit sample invoices for compliance checks. / فحص الامتثال. */
  async complianceCheck(csid: Csid, p: SubmissionPayload): Promise<SubmissionResult> {
    return this.submit("/compliance/invoices", csid, p, {});
  }

  /** Step 3: exchange compliance CSID for production CSID. / الحصول على شهادة الإنتاج. */
  async requestProductionCsid(complianceCsid: Csid): Promise<Csid> {
    const { status, data } = await this.post(
      "/production/csids",
      { compliance_request_id: complianceCsid.requestId },
      { Authorization: ZatcaClient.basic(complianceCsid) },
    );
    return ZatcaClient.toCsid(status, data);
  }

  /** Report a simplified (B2C) invoice — within 24 hours of issuance. / إبلاغ الفاتورة المبسطة. */
  async report(csid: Csid, p: SubmissionPayload): Promise<SubmissionResult> {
    return this.submit("/invoices/reporting/single", csid, p, { "Clearance-Status": "0" });
  }

  /** Clear a standard (B2B) invoice before sharing it with the buyer. / اعتماد الفاتورة الضريبية. */
  async clear(csid: Csid, p: SubmissionPayload): Promise<SubmissionResult> {
    return this.submit("/invoices/clearance/single", csid, p, { "Clearance-Status": "1" });
  }

  private async submit(path: string, csid: Csid, p: SubmissionPayload, extra: Record<string, string>): Promise<SubmissionResult> {
    const { status, data } = await this.post(
      path,
      { invoiceHash: p.invoiceHash, uuid: p.uuid, invoice: Buffer.from(p.xml).toString("base64") },
      { Authorization: ZatcaClient.basic(csid), ...extra },
    );
    // 200 = accepted, 202 = accepted with warnings, 400 = rejected (still has a validation body).
    if (![200, 202, 400].includes(status) || !isObj(data)) throw new ZatcaApiError(status, data);
    const raw = data as RawValidation;
    return {
      httpStatus: status,
      status: raw.clearanceStatus ?? raw.reportingStatus ?? (status === 400 ? "REJECTED" : "UNKNOWN"),
      warnings: raw.validationResults?.warningMessages ?? [],
      errors: raw.validationResults?.errorMessages ?? [],
      ...(raw.clearedInvoice ? { clearedInvoice: raw.clearedInvoice } : {}),
    };
  }
}
