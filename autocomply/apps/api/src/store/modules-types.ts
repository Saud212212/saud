import type { BandThresholds, LicenseType, PurchaseType, SalesLine, VatCategory } from "@autocomply/compliance-core";
import type { InvoiceForReview } from "@autocomply/ai";
import type { EgsRecord, InvoiceStatus } from "./types.js";

/**
 * Persistence port for the compliance modules (tax, HR/GOSI/Nitaqat/WPS, licences, banking).
 * Same rules as the core Store: tenantId always comes from the verified token.
 * منفذ التخزين لوحدات الامتثال؛ معرّف المنشأة من رمز الدخول فقط.
 */
export interface SettingsRecord {
  vatFrequency: "MONTHLY" | "QUARTERLY";
  zakatCalendar: "HIJRI" | "GREGORIAN";
  nitaqatThresholds: BandThresholds | null;
  nitaqatActivity: string | null;
  salaryDueDay: number;
  molEstablishmentId: string | null;
  alertWebhookUrl: string | null;
  bankOpeningBalance: number;
  bankBalanceAt: Date | null;
}

export const DEFAULT_SETTINGS: SettingsRecord = {
  vatFrequency: "QUARTERLY", zakatCalendar: "GREGORIAN", nitaqatThresholds: null, nitaqatActivity: null, salaryDueDay: 1,
  molEstablishmentId: null, alertWebhookUrl: null, bankOpeningBalance: 0, bankBalanceAt: null,
};

export interface EmployeeData {
  fullName: string;
  nationality: "SAUDI" | "NON_SAUDI";
  nationalId: string | null;
  gosiNumber: string | null;
  basicWage: number;
  housingAllowance: number;
  otherAllowances: number;
  iban: string | null;
  jobTitle: string | null;
  hireDate: Date;
  iqamaExpiry: Date | null;
  workPermitExpiry: Date | null;
  contractEndDate: Date | null;
  terminatedAt: Date | null;
  gosiRegisteredWage: number | null;
  gosiFirstRegisteredAt: Date | null;
  gosiHadPriorContribution: boolean;
  gccNational: boolean;
  disabled: boolean;
  ftePct: number;
}

export interface EmployeeRecord extends EmployeeData { id: string }

export interface PurchaseData {
  supplierName: string;
  supplierVatNumber: string | null;
  invoiceNumber: string | null;
  issueDate: Date;
  type: PurchaseType;
  category: VatCategory;
  netAmount: number;
  vatAmount: number;
  deductible: boolean;
  source: "MANUAL" | "OCR" | "QR";
}
export interface PurchaseRecord extends PurchaseData { id: string }

export interface PayrollItemData {
  employeeId: string;
  fullName: string;
  idNumber: string;
  iban: string;
  basic: number;
  housing: number;
  otherAllowances: number;
  deductions: number;
  net: number;
}
export interface PayrollRunRecord {
  id: string;
  period: string;
  status: "DRAFT" | "APPROVED" | "PAID";
  paidAt: Date | null;
  createdAt: Date;
  items: PayrollItemData[];
}

export interface LicenseData {
  type: LicenseType;
  name: string;
  number: string | null;
  issuer: string | null;
  expiresAt: Date;
  notes: string | null;
}
export interface LicenseRecord extends LicenseData { id: string }

export interface WhtPaymentData {
  payeeName: string;
  country: string;
  type: string;
  relatedParty: boolean;
  treatyRateBp: number | null;
  amount: number;
  tax: number;
  paidAt: Date;
}
export interface WhtPaymentRecord extends WhtPaymentData { id: string }

export interface BankTxData {
  bookedAt: Date;
  amount: number;
  description: string;
  reference: string | null;
  externalId: string;
  source: "IMPORT" | "OPEN_BANKING";
}
export interface BankTxRecord extends BankTxData { id: string; matchedInvoiceId: string | null }

export interface ReceivableRecord {
  id: string;
  number: string;
  issuedAt: Date;
  totalInclVat: number;
  amountPaid: number;
  customerName: string | null;
}

export interface SubmissionRecord {
  id: string;
  uuid: string;
  invoiceHash: string;
  xml: string;
  profile: "standard" | "simplified";
  status: InvoiceStatus;
  retryCount: number;
  issuedAt: Date;
  egs: EgsRecord;
}

export interface InvoiceDetail {
  id: string;
  billingReference: string | null;
  noteReason: string | null;
  customer: { registrationName: string; vatNumber: string | null } | null;
  lines: { name: string; quantity: number; unitPrice: number; discount: number; category: VatCategory; vatRateBp: number; netAmount: number; vatAmount: number }[];
}

export type StoreOrderStatus = "PROCESSING" | "ISSUED" | "WAITING" | "REVIEW" | "FAILED";
export interface StoreConnectionRecord { id: string; platform: "salla" | "zid"; name: string; externalStoreId: string | null; lastEventAt: Date | null; createdAt: Date }
export interface StoreOrderRecord { id: string; connectionId: string; externalOrderId: string; orderNumber: string | null; status: StoreOrderStatus; reason: string | null; invoiceId: string | null; updatedAt: Date }

export type AddonStatus = "PENDING" | "PAID" | "SCHEDULED" | "FULFILLED" | "CANCELED";
export interface AddonOrderRecord {
  id: string; tenantId: string; userId: string | null; product: string; sku: string; quantity: number; unitPrice: number; amount: number;
  status: AddonStatus; details: Record<string, unknown>; result: unknown; opsNote: string | null; paidAt: Date | null; fulfilledAt: Date | null; createdAt: Date;
}
export interface ArchiveCandidate { id: string; tenantId: string; number: string; uuid: string; issuedAt: Date; xml: string }
export interface ExportInvoice {
  number: string; uuid: string; issuedAt: Date; profile: string; kind: string; status: string; customerName: string | null;
  billingReference: string | null; totalExclVat: number; totalVat: number; totalInclVat: number; amountPaid: number; xml: string;
}

export interface ApiKeyRecord { id: string; name: string; prefix: string; lastUsedAt: Date | null; revokedAt: Date | null; createdAt: Date }

export interface ModulesStore {
  // ---- add-ons / الخدمات الإضافية ----
  createAddonOrder(tenantId: string, o: { userId: string | null; product: string; sku: string; quantity: number; unitPrice: number; amount: number; details: Record<string, unknown> }): Promise<AddonOrderRecord>;
  getAddonOrder(tenantId: string, id: string): Promise<AddonOrderRecord | null>;
  listAddonOrders(tenantId: string): Promise<AddonOrderRecord[]>;
  /** PENDING → PAID once; false if it was not pending (duplicate or replayed webhook). / مرة واحدة فقط. */
  markAddonPaid(tenantId: string, id: string, providerPaymentId: string, at: Date): Promise<boolean>;
  /** Tenant-scoped status/result change (report delivery). */
  updateAddonOrder(tenantId: string, id: string, patch: { status?: AddonStatus; result?: unknown; fulfilledAt?: Date }): Promise<void>;
  /** System scope (operations team): orders by product and status, oldest first. */
  listAddonOrdersForOps(product: string, statuses: AddonStatus[]): Promise<AddonOrderRecord[]>;
  opsUpdateAddonOrder(id: string, patch: { status: AddonStatus; opsNote: string | null; fulfilledAt?: Date }): Promise<AddonOrderRecord | null>;

  // ---- invoice archive & export / الأرشفة والتصدير ----
  /** System scope: cleared/reported invoices not yet in the write-once archive, oldest first. */
  listUnarchivedInvoices(limit: number): Promise<ArchiveCandidate[]>;
  markInvoiceArchived(id: string, key: string, at: Date): Promise<void>;
  /** How many of the tenant's final invoices are archived / still waiting. */
  archiveBacklog(tenantId: string): Promise<{ archived: number; pending: number }>;
  /** Invoices issued in [from, to), oldest first, at most limit (+1 to detect overflow). */
  listInvoicesForExport(tenantId: string, from: Date, to: Date, limit: number): Promise<ExportInvoice[]>;

  // ---- e-commerce connectors / ربط المتاجر ----
  createStoreConnection(tenantId: string, c: { platform: "salla" | "zid"; name: string; externalStoreId: string | null; secretEnc: string }): Promise<StoreConnectionRecord>;
  listStoreConnections(tenantId: string): Promise<StoreConnectionRecord[]>;
  deleteStoreConnection(tenantId: string, id: string): Promise<boolean>;
  /** System scope: resolve a webhook's connection id. / نطاق النظام. */
  findStoreConnection(id: string): Promise<(StoreConnectionRecord & { tenantId: string; secretEnc: string }) | null>;
  touchStoreConnection(id: string, now: Date): Promise<void>;
  /**
   * Atomically take an order for processing: true when it is new or was WAITING/FAILED; false when
   * it is already PROCESSING, ISSUED or REVIEW (so a webhook retry never issues twice).
   * حجز الطلب للمعالجة دون تكرار الإصدار.
   */
  claimStoreOrder(tenantId: string, connectionId: string, externalOrderId: string): Promise<boolean>;
  finishStoreOrder(tenantId: string, connectionId: string, externalOrderId: string, r: { status: Exclude<StoreOrderStatus, "PROCESSING">; reason: string | null; invoiceId: string | null; orderNumber: string | null }): Promise<void>;
  /** Mark a refund/cancel of an order (flags ISSUED orders for a credit note). */
  flagStoreOrder(tenantId: string, connectionId: string, externalOrderId: string, reason: string): Promise<StoreOrderRecord | null>;
  listStoreOrders(tenantId: string, connectionId: string, limit: number): Promise<StoreOrderRecord[]>;

  createApiKey(tenantId: string, k: { name: string; prefix: string; keyHash: string; createdBy: string | null }): Promise<ApiKeyRecord>;
  listApiKeys(tenantId: string): Promise<ApiKeyRecord[]>;
  revokeApiKey(tenantId: string, id: string, now: Date): Promise<boolean>;
  /** System scope: resolve a presented key (by hash) to its tenant. / نطاق النظام. */
  findApiKey(keyHash: string): Promise<{ id: string; tenantId: string; revokedAt: Date | null } | null>;
  touchApiKey(id: string, now: Date): Promise<void>;
  getInvoiceDetail(tenantId: string, invoiceId: string): Promise<InvoiceDetail | null>;
  getSettings(tenantId: string): Promise<SettingsRecord>;
  updateSettings(tenantId: string, patch: Partial<SettingsRecord>): Promise<SettingsRecord>;

  listEmployees(tenantId: string, includeTerminated: boolean): Promise<EmployeeRecord[]>;
  getEmployee(tenantId: string, id: string): Promise<EmployeeRecord | null>;
  createEmployee(tenantId: string, data: EmployeeData): Promise<EmployeeRecord>;
  updateEmployee(tenantId: string, id: string, patch: Partial<EmployeeData>): Promise<EmployeeRecord | null>;

  listPurchases(tenantId: string, from: Date, to: Date): Promise<PurchaseRecord[]>;
  createPurchase(tenantId: string, data: PurchaseData): Promise<PurchaseRecord>;
  deletePurchase(tenantId: string, id: string): Promise<boolean>;

  /** Lines of issued invoices in [from, to), excluding rejected ones. / بنود المبيعات للفترة. */
  listSalesLines(tenantId: string, from: Date, to: Date): Promise<SalesLine[]>;
  listInvoicesForReview(tenantId: string, since: Date): Promise<InvoiceForReview[]>;
  listOpenReceivables(tenantId: string): Promise<ReceivableRecord[]>;

  getPayrollRun(tenantId: string, id: string): Promise<PayrollRunRecord | null>;
  listPayrollRuns(tenantId: string): Promise<PayrollRunRecord[]>;
  /** Throws Error("UNIQUE:period") when a run exists for the period. */
  createPayrollRun(tenantId: string, period: string, items: PayrollItemData[]): Promise<PayrollRunRecord>;
  setPayrollStatus(tenantId: string, id: string, status: PayrollRunRecord["status"], paidAt: Date | null): Promise<PayrollRunRecord | null>;

  listLicenses(tenantId: string): Promise<LicenseRecord[]>;
  createLicense(tenantId: string, data: LicenseData): Promise<LicenseRecord>;
  updateLicense(tenantId: string, id: string, patch: Partial<LicenseData>): Promise<LicenseRecord | null>;
  deleteLicense(tenantId: string, id: string): Promise<boolean>;

  listWhtPayments(tenantId: string, from: Date, to: Date): Promise<WhtPaymentRecord[]>;
  createWhtPayment(tenantId: string, data: WhtPaymentData): Promise<WhtPaymentRecord>;

  /** Inserts rows not seen before (by externalId); returns how many were new. */
  importBankTransactions(tenantId: string, rows: BankTxData[]): Promise<number>;
  listBankTransactions(tenantId: string, limit: number): Promise<BankTxRecord[]>;
  matchBankTransaction(tenantId: string, txId: string, invoiceId: string): Promise<void>;

  setComplianceRequestId(tenantId: string, egsId: string, requestId: string): Promise<void>;
  getComplianceRequestId(tenantId: string, egsId: string): Promise<string | null>;

  // ---- system scope (workers) / نطاق النظام للمهام الخلفية ----
  /** Invoices still unreported whose back-off has elapsed, across tenants. */
  listInvoicesDueForRetry(now: Date, limit: number): Promise<{ tenantId: string; invoiceId: string }[]>;
  getSubmission(tenantId: string, invoiceId: string): Promise<SubmissionRecord | null>;
  recordRetry(tenantId: string, invoiceId: string, status: InvoiceStatus, response: unknown, now: Date, clearedXml?: string): Promise<void>;
  listTenantIds(): Promise<string[]>;
}

/** Exponential back-off between ZATCA retries: 1, 2, 4 … capped at 60 minutes. */
export function retryBackoffMs(retryCount: number): number {
  return Math.min(60, 2 ** Math.min(retryCount, 6)) * 60_000;
}

export const MAX_RETRIES = 48;
