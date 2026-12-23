import type { PlanId, Role, SubscriptionStatus } from "@autocomply/auth";
import type { VatCategory } from "@autocomply/compliance-core";
import type { InvoiceKind, InvoiceProfile } from "@autocomply/zatca";

/**
 * Persistence port. Two adapters implement it: PrismaStore (production, RLS-backed) and
 * MemoryStore (tests/dev). Every tenant-scoped method takes tenantId explicitly; it is always
 * taken from the verified access token, never from the request body.
 * منفذ التخزين: كل عملية خاصة بمنشأة تستقبل معرّف المنشأة من رمز الوصول فقط.
 */
export interface Address {
  street: string;
  buildingNumber: string;
  citySubdivision: string;
  city: string;
  postalZone: string;
}

export interface TenantRecord {
  id: string;
  legalNameAr: string;
  vatNumber: string;
  crNumber: string | null;
  address: Address;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  /** Two-factor state. secretEnc is set during enrolment; enabledAt once confirmed. */
  mfa?: UserMfa | undefined;
}

export interface UserMfa {
  secretEnc: string | null;
  enabledAt: Date | null;
  lastStep: number | null;
  recoveryCodesLeft: number;
}

export interface SessionRecord {
  userId: string;
  tenantId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface SubscriptionRecord {
  planId: PlanId;
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
}

export type EgsEnvironment = "sandbox" | "simulation" | "production";
export type EgsStatus = "PENDING_ONBOARDING" | "COMPLIANCE" | "ACTIVE" | "REVOKED";

export interface EgsRecord {
  id: string;
  name: string;
  environment: EgsEnvironment;
  status: EgsStatus;
  certificate: string | null;
  privateKeyEnc: string | null;
  csidSecretEnc: string | null;
}

export type InvoiceStatus = "SIGNED" | "REPORTED" | "CLEARED" | "REJECTED" | "PENDING_RETRY";

export interface InvoiceLineData {
  name: string;
  quantity: number;
  unitCode: string;
  unitPrice: number;
  discount: number;
  category: VatCategory;
  vatRateBp: number;
  exemptionReasonCode: string | null;
  netAmount: number;
  vatAmount: number;
}

export interface NewInvoiceData {
  number: string;
  uuid: string;
  profile: InvoiceProfile;
  kind: InvoiceKind;
  icv: number;
  invoiceHash: string;
  previousHash: string;
  billingReference: string | null;
  noteReason: string | null;
  totalExclVat: number;
  totalVat: number;
  totalInclVat: number;
  xml: string;
  qr: string;
  issuedAt: Date;
  customer: { registrationName: string; vatNumber: string | null } | null;
  lines: InvoiceLineData[];
}

export interface InvoiceRecord {
  id: string;
  number: string;
  uuid: string;
  profile: InvoiceProfile;
  kind: InvoiceKind;
  status: InvoiceStatus;
  icv: number;
  invoiceHash: string;
  totalExclVat: number;
  totalVat: number;
  totalInclVat: number;
  amountPaid: number;
  issuedAt: Date;
  customerName: string | null;
  qr: string;
  zatcaResponse: unknown;
}

export interface MonthlyTotal {
  /** "YYYY-MM" */
  month: string;
  invoices: number;
  sales: number;
  vat: number;
  collected: number;
}

export interface ChainContext {
  egs: EgsRecord;
  icv: number;
  previousInvoiceHash: string;
}

export interface SignupInput {
  tenant: Omit<TenantRecord, "id">;
  user: Omit<UserRecord, "id">;
  subscription: SubscriptionRecord;
  initialInvoiceHash: string;
}

export interface PaymentInput {
  provider: string;
  providerPaymentId: string;
  amount: number;
  platformFee: number;
  method: string | null;
  receivedAt: Date;
}

export interface DashboardStats {
  invoicesThisMonth: number;
  revenueThisMonth: number;
  vatThisMonth: number;
  outstanding: number;
  rejected: number;
  pendingRetry: number;
}

export interface AuditEntry {
  actorUserId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  ip: string | null;
  metadata?: Record<string, unknown>;
}

export interface Store {
  // ---- system scope (no tenant context yet) / نطاق النظام ----
  createTenantWithOwner(input: SignupInput): Promise<{ tenantId: string; userId: string }>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  getUser(userId: string): Promise<UserRecord | null>;
  // ---- two-factor authentication (users are global, so system scope) / التحقق الثنائي ----
  /** Start (or restart) enrolment with a new pending secret; null clears it. */
  setTotpSecret(userId: string, secretEnc: string | null): Promise<void>;
  enableTotp(userId: string, recoveryCodeHashes: string[], at: Date): Promise<void>;
  disableTotp(userId: string): Promise<void>;
  /** Atomically record `step` only if it is newer than the last accepted one. / منع إعادة الاستخدام. */
  claimTotpStep(userId: string, step: number): Promise<boolean>;
  /** Atomically remove a recovery code hash; false if it was not there. */
  consumeRecoveryCode(userId: string, hash: string): Promise<boolean>;
  listMemberships(userId: string): Promise<{ tenantId: string; role: Role; tenantName: string }[]>;
  createSession(s: { userId: string; tenantId: string; tokenHash: string; expiresAt: Date; userAgent: string | null; ip: string | null }): Promise<void>;
  findSession(tokenHash: string): Promise<SessionRecord | null>;
  revokeSession(tokenHash: string): Promise<void>;
  revokeAllSessions(userId: string): Promise<void>;
  /** Returns false if this webhook event id was already processed. / منع التكرار. */
  claimWebhookEvent(id: string, provider: string): Promise<boolean>;

  // ---- tenant scope / نطاق المنشأة ----
  getTenant(tenantId: string): Promise<TenantRecord | null>;
  getMembershipRole(tenantId: string, userId: string): Promise<Role | null>;
  getSubscription(tenantId: string): Promise<SubscriptionRecord | null>;
  updateSubscription(tenantId: string, s: SubscriptionRecord): Promise<void>;
  countInvoicesSince(tenantId: string, since: Date): Promise<number>;
  getActiveEgs(tenantId: string): Promise<EgsRecord | null>;
  upsertEgs(tenantId: string, egs: Omit<EgsRecord, "id"> & { id?: string }): Promise<EgsRecord>;
  /**
   * Atomically lock the EGS chain, call `build` with the next ICV/PIH, persist the invoice and
   * advance the chain. / إصدار فاتورة مع تقدّم السلسلة بشكل ذري.
   */
  issueInvoice(tenantId: string, egsId: string, build: (ctx: ChainContext) => NewInvoiceData): Promise<InvoiceRecord>;
  updateInvoiceSubmission(tenantId: string, invoiceId: string, status: InvoiceStatus, response: unknown, replacementXml?: string): Promise<void>;
  listInvoices(tenantId: string, limit: number, offset: number): Promise<InvoiceRecord[]>;
  /** Net sales / VAT / count / collected per calendar month (UTC) since `since`. / إجماليات شهرية. */
  monthlyTotals(tenantId: string, since: Date): Promise<MonthlyTotal[]>;
  getInvoice(tenantId: string, invoiceId: string): Promise<InvoiceRecord | null>;
  getInvoiceXml(tenantId: string, invoiceId: string): Promise<string | null>;
  /** Idempotent on (provider, providerPaymentId). Returns false if already recorded. */
  recordInvoicePayment(tenantId: string, invoiceId: string, p: PaymentInput): Promise<boolean>;
  dashboard(tenantId: string, monthStart: Date): Promise<DashboardStats>;
  appendAudit(tenantId: string, e: AuditEntry): Promise<void>;
}
