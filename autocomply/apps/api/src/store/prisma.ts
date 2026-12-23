import { withTenant, Prisma, type PrismaClient, type TenantTx } from "@autocomply/db";
import type {
  AuditEntry, ChainContext, DashboardStats, EgsRecord, InvoiceRecord, InvoiceStatus, NewInvoiceData, PaymentInput,
  MonthlyTotal, SignupInput, Store, UserRecord, SubscriptionRecord,
} from "./types.js";

/**
 * Production Store backed by PostgreSQL. `system` = owner connection (auth/webhooks only),
 * `app` = autocomply_app connection subject to Row-Level Security for every tenant query.
 * تخزين الإنتاج: اتصال نظام للمصادقة فقط، واتصال تطبيق خاضع لسياسات RLS.
 */
type InvoiceRow = Prisma.InvoiceGetPayload<{ include: { customer: { select: { registrationName: true } } } }>;

const toInvoice = (r: InvoiceRow): InvoiceRecord => ({
  id: r.id, number: r.number, uuid: r.uuid, profile: r.profile, kind: r.kind, status: r.status, icv: r.icv,
  invoiceHash: r.invoiceHash, totalExclVat: Number(r.totalExclVat), totalVat: Number(r.totalVat),
  totalInclVat: Number(r.totalInclVat), amountPaid: Number(r.amountPaid), issuedAt: r.issuedAt,
  customerName: r.customer?.registrationName ?? null, qr: r.qr, zatcaResponse: r.zatcaResponse,
});

const toEgs = (e: { id: string; name: string; environment: EgsRecord["environment"]; status: EgsRecord["status"]; certificate: string | null; privateKeyEnc: string | null; csidSecretEnc: string | null }): EgsRecord => ({
  id: e.id, name: e.name, environment: e.environment, status: e.status, certificate: e.certificate, privateKeyEnc: e.privateKeyEnc, csidSecretEnc: e.csidSecretEnc,
});

const toUser = (u: Prisma.UserGetPayload<object>): UserRecord => ({
  id: u.id, email: u.email, passwordHash: u.passwordHash, fullName: u.fullName,
  mfa: { secretEnc: u.totpSecretEnc, enabledAt: u.totpEnabledAt, lastStep: u.totpLastStep, recoveryCodesLeft: u.recoveryCodeHashes.length },
});

const withCustomer = { customer: { select: { registrationName: true } } } as const;

export class PrismaStore implements Store {
  constructor(private readonly system: PrismaClient, private readonly app: PrismaClient) {}

  private t<T>(tenantId: string, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    return withTenant(this.app, tenantId, fn);
  }

  async createTenantWithOwner(input: SignupInput) {
    try {
      return await this.system.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({ data: { legalNameAr: input.tenant.legalNameAr, vatNumber: input.tenant.vatNumber, crNumber: input.tenant.crNumber, ...input.tenant.address } });
        const user = await tx.user.create({ data: input.user });
        await tx.membership.create({ data: { tenantId: tenant.id, userId: user.id, role: "OWNER" } });
        await tx.subscription.create({ data: { tenantId: tenant.id, ...input.subscription } });
        await tx.egsUnit.create({ data: { tenantId: tenant.id, name: "Main", environment: "sandbox", lastInvoiceHash: input.initialInvoiceHash } });
        return { tenantId: tenant.id, userId: user.id };
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new Error(`UNIQUE:${String(e.meta?.target ?? "")}`);
      throw e;
    }
  }
  async findUserByEmail(email: string) { const u = await this.system.user.findUnique({ where: { email } }); return u ? toUser(u) : null; }
  async getUser(id: string) { const u = await this.system.user.findUnique({ where: { id } }); return u ? toUser(u) : null; }
  async setTotpSecret(userId: string, secretEnc: string | null) {
    await this.system.user.update({ where: { id: userId }, data: { totpSecretEnc: secretEnc, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  }
  async enableTotp(userId: string, hashes: string[], at: Date) {
    await this.system.user.update({ where: { id: userId }, data: { totpEnabledAt: at, recoveryCodeHashes: hashes } });
  }
  async disableTotp(userId: string) {
    await this.system.user.update({ where: { id: userId }, data: { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null, recoveryCodeHashes: [] } });
  }
  async claimTotpStep(userId: string, step: number) {
    const n = await this.system.$executeRaw`UPDATE users SET "totpLastStep" = ${step} WHERE id = ${userId}::uuid AND ("totpLastStep" IS NULL OR "totpLastStep" < ${step})`;
    return n === 1;
  }
  async consumeRecoveryCode(userId: string, hash: string) {
    const n = await this.system.$executeRaw`UPDATE users SET "recoveryCodeHashes" = array_remove("recoveryCodeHashes", ${hash}) WHERE id = ${userId}::uuid AND ${hash} = ANY("recoveryCodeHashes")`;
    return n === 1;
  }
  async listMemberships(userId: string) {
    const rows = await this.system.membership.findMany({ where: { userId }, include: { tenant: { select: { legalNameAr: true } } } });
    return rows.map((m) => ({ tenantId: m.tenantId, role: m.role, tenantName: m.tenant.legalNameAr }));
  }
  async createSession(s: { userId: string; tenantId: string; tokenHash: string; expiresAt: Date; userAgent: string | null; ip: string | null }) {
    await this.system.session.create({ data: { userId: s.userId, tenantId: s.tenantId, refreshTokenHash: s.tokenHash, expiresAt: s.expiresAt, userAgent: s.userAgent, ip: s.ip } });
  }
  async findSession(h: string) {
    const s = await this.system.session.findUnique({ where: { refreshTokenHash: h } });
    return s ? { userId: s.userId, tenantId: s.tenantId, expiresAt: s.expiresAt, revokedAt: s.revokedAt } : null;
  }
  async revokeSession(h: string) { await this.system.session.updateMany({ where: { refreshTokenHash: h, revokedAt: null }, data: { revokedAt: new Date() } }); }
  async revokeAllSessions(userId: string) { await this.system.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }); }
  async claimWebhookEvent(id: string, provider: string) {
    const r = await this.system.webhookEvent.createMany({ data: [{ id: `${provider}:${id}`, provider }], skipDuplicates: true });
    return r.count === 1;
  }

  async getTenant(tenantId: string) {
    const t = await this.t(tenantId, (tx) => tx.tenant.findUnique({ where: { id: tenantId } }));
    return t ? { id: t.id, legalNameAr: t.legalNameAr, vatNumber: t.vatNumber, crNumber: t.crNumber, address: { street: t.street, buildingNumber: t.buildingNumber, citySubdivision: t.citySubdivision, city: t.city, postalZone: t.postalZone } } : null;
  }
  async getMembershipRole(tenantId: string, userId: string) {
    const m = await this.t(tenantId, (tx) => tx.membership.findUnique({ where: { tenantId_userId: { tenantId, userId } } }));
    return m?.role ?? null;
  }
  async getSubscription(tenantId: string) {
    const s = await this.t(tenantId, (tx) => tx.subscription.findUnique({ where: { tenantId } }));
    return s ? { planId: s.planId, status: s.status, currentPeriodEnd: s.currentPeriodEnd } : null;
  }
  async updateSubscription(tenantId: string, s: SubscriptionRecord) {
    await this.t(tenantId, (tx) => tx.subscription.update({ where: { tenantId }, data: s }));
  }
  countInvoicesSince(tenantId: string, since: Date) { return this.t(tenantId, (tx) => tx.invoice.count({ where: { tenantId, issuedAt: { gte: since } } })); }
  async getActiveEgs(tenantId: string) {
    const e = await this.t(tenantId, (tx) => tx.egsUnit.findFirst({ where: { tenantId, status: { in: ["ACTIVE", "COMPLIANCE"] } }, orderBy: { status: "asc" } }));
    return e ? toEgs(e) : null;
  }
  async upsertEgs(tenantId: string, egs: Omit<EgsRecord, "id"> & { id?: string }) {
    const { id, ...data } = egs;
    return this.t(tenantId, async (tx) => {
      const existing = id ? await tx.egsUnit.findFirst({ where: { id, tenantId } }) : await tx.egsUnit.findFirst({ where: { tenantId }, orderBy: { createdAt: "asc" } });
      const row = existing
        ? await tx.egsUnit.update({ where: { id: existing.id }, data })
        : await tx.egsUnit.create({ data: { ...data, tenantId, lastInvoiceHash: "" } });
      return toEgs(row);
    });
  }
  async issueInvoice(tenantId: string, egsId: string, build: (ctx: ChainContext) => NewInvoiceData) {
    return this.t(tenantId, async (tx) => {
      // Row lock serialises the ICV/PIH chain per EGS. / قفل الصف لضمان تسلسل السلسلة.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM egs_units WHERE id = ${egsId}::uuid AND "tenantId" = ${tenantId}::uuid FOR UPDATE`;
      if (locked.length !== 1) throw new Error("NOT_FOUND");
      const egs = await tx.egsUnit.findUniqueOrThrow({ where: { id: egsId } });
      const data = build({ egs: toEgs(egs), icv: egs.lastIcv + 1, previousInvoiceHash: egs.lastInvoiceHash });
      const customer = data.customer
        ? await tx.customer.create({ data: { tenantId, registrationName: data.customer.registrationName, vatNumber: data.customer.vatNumber } })
        : null;
      const inv = await tx.invoice.create({
        data: {
          tenantId, egsUnitId: egsId, customerId: customer?.id ?? null, number: data.number, uuid: data.uuid, profile: data.profile,
          kind: data.kind, status: "SIGNED", icv: data.icv, invoiceHash: data.invoiceHash, previousHash: data.previousHash,
          billingReference: data.billingReference, noteReason: data.noteReason, totalExclVat: BigInt(data.totalExclVat),
          totalVat: BigInt(data.totalVat), totalInclVat: BigInt(data.totalInclVat), xml: data.xml, qr: data.qr, issuedAt: data.issuedAt,
          lines: {
            create: data.lines.map((l, i) => ({
              tenantId, position: i + 1, name: l.name, quantity: new Prisma.Decimal(l.quantity), unitCode: l.unitCode,
              unitPrice: BigInt(l.unitPrice), discount: BigInt(l.discount), category: l.category, vatRateBp: l.vatRateBp,
              exemptionReasonCode: l.exemptionReasonCode, netAmount: BigInt(l.netAmount), vatAmount: BigInt(l.vatAmount),
            })),
          },
        },
        include: withCustomer,
      });
      await tx.egsUnit.update({ where: { id: egsId }, data: { lastIcv: data.icv, lastInvoiceHash: data.invoiceHash } });
      return toInvoice(inv);
    });
  }
  async updateInvoiceSubmission(tenantId: string, id: string, status: InvoiceStatus, response: unknown, xml?: string) {
    await this.t(tenantId, (tx) =>
      tx.invoice.update({ where: { id }, data: { status, zatcaResponse: (response ?? Prisma.JsonNull) as Prisma.InputJsonValue, submittedAt: new Date(), ...(xml ? { xml } : {}) } }),
    );
  }
  async listInvoices(tenantId: string, limit: number, offset: number) {
    const rows = await this.t(tenantId, (tx) => tx.invoice.findMany({ where: { tenantId }, orderBy: { issuedAt: "desc" }, take: limit, skip: offset, include: withCustomer }));
    return rows.map(toInvoice);
  }
  async getInvoice(tenantId: string, id: string) {
    const r = await this.t(tenantId, (tx) => tx.invoice.findFirst({ where: { id, tenantId }, include: withCustomer }));
    return r ? toInvoice(r) : null;
  }
  async getInvoiceXml(tenantId: string, id: string) {
    const r = await this.t(tenantId, (tx) => tx.invoice.findFirst({ where: { id, tenantId }, select: { xml: true } }));
    return r?.xml ?? null;
  }
  async recordInvoicePayment(tenantId: string, invoiceId: string, p: PaymentInput) {
    return this.t(tenantId, async (tx) => {
      const created = await tx.payment.createMany({
        data: [{ tenantId, invoiceId, provider: p.provider, providerPaymentId: p.providerPaymentId, status: "PAID", amount: BigInt(p.amount), platformFee: BigInt(p.platformFee), method: p.method, receivedAt: p.receivedAt }],
        skipDuplicates: true,
      });
      if (created.count === 0) return false;
      await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid: { increment: BigInt(p.amount) } } });
      return true;
    });
  }
  async monthlyTotals(tenantId: string, since: Date): Promise<MonthlyTotal[]> {
    return this.t(tenantId, async (tx) => {
      const rows = await tx.$queryRaw<{ month: string; n: bigint; sales: bigint | null; vat: bigint | null; collected: bigint | null }[]>`
        SELECT to_char(date_trunc('month', "issuedAt" AT TIME ZONE 'UTC'), 'YYYY-MM') AS month,
               count(*) AS n,
               sum(CASE WHEN kind = 'credit_note' THEN -"totalExclVat" ELSE "totalExclVat" END) AS sales,
               sum(CASE WHEN kind = 'credit_note' THEN -"totalVat" ELSE "totalVat" END) AS vat,
               sum(CASE WHEN kind = 'invoice' THEN "amountPaid" ELSE 0 END) AS collected
        FROM invoices WHERE "tenantId" = ${tenantId}::uuid AND "issuedAt" >= ${since} AND status <> 'REJECTED'
        GROUP BY 1 ORDER BY 1`;
      return rows.map((r) => ({ month: r.month, invoices: Number(r.n), sales: Number(r.sales ?? 0), vat: Number(r.vat ?? 0), collected: Number(r.collected ?? 0) }));
    });
  }

  async dashboard(tenantId: string, monthStart: Date): Promise<DashboardStats> {
    return this.t(tenantId, async (tx) => {
      const [month] = await tx.$queryRaw<{ n: bigint; revenue: bigint | null; vat: bigint | null }[]>`
        SELECT count(*) AS n,
               sum(CASE WHEN kind = 'credit_note' THEN -"totalExclVat" ELSE "totalExclVat" END) AS revenue,
               sum(CASE WHEN kind = 'credit_note' THEN -"totalVat" ELSE "totalVat" END) AS vat
        FROM invoices WHERE "tenantId" = ${tenantId}::uuid AND "issuedAt" >= ${monthStart} AND status <> 'REJECTED'`;
      const [out] = await tx.$queryRaw<{ outstanding: bigint | null }[]>`
        SELECT sum(GREATEST("totalInclVat" - "amountPaid", 0)) AS outstanding
        FROM invoices WHERE "tenantId" = ${tenantId}::uuid AND kind = 'invoice' AND status <> 'REJECTED'`;
      const rejected = await tx.invoice.count({ where: { tenantId, status: "REJECTED" } });
      const pendingRetry = await tx.invoice.count({ where: { tenantId, status: "PENDING_RETRY" } });
      return {
        invoicesThisMonth: Number(month?.n ?? 0), revenueThisMonth: Number(month?.revenue ?? 0), vatThisMonth: Number(month?.vat ?? 0),
        outstanding: Number(out?.outstanding ?? 0), rejected, pendingRetry,
      };
    });
  }
  async appendAudit(tenantId: string, e: AuditEntry) {
    await this.t(tenantId, (tx) =>
      tx.auditLog.create({ data: { tenantId, actorUserId: e.actorUserId, action: e.action, entity: e.entity, entityId: e.entityId, ip: e.ip, metadata: (e.metadata ?? Prisma.JsonNull) as Prisma.InputJsonValue } }),
    );
  }
}
