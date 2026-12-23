import { randomUUID } from "node:crypto";
import { checkEntitlement } from "@autocomply/auth";
import { computeVatTotals, type Halalas, type VatCategory } from "@autocomply/compliance-core";
import { signInvoice, type InvoiceInput, type InvoiceKind, type InvoiceProfile } from "@autocomply/zatca";
import { decryptSecret } from "../crypto.js";
import type { InvoiceRecord, InvoiceStatus, Store } from "../store/types.js";
import type { ZatcaSubmitter } from "./zatca-submitter.js";

/**
 * Invoice issuance workflow: entitlement → sign (chain-locked) → submit → persist outcome.
 * سير عمل إصدار الفاتورة: التحقق من الخطة ← التوقيع ← الإرسال للهيئة ← حفظ النتيجة.
 */
export interface IssueInvoiceCommand {
  profile: InvoiceProfile;
  kind: InvoiceKind;
  buyer?: {
    registrationName: string;
    vatNumber?: string | undefined;
    address?: { street: string; buildingNumber: string; citySubdivision: string; city: string; postalZone: string; countryCode: string } | undefined;
  } | undefined;
  lines: { name: string; quantity: number; unitPrice: number; discount?: number | undefined; category: VatCategory; exemptionReasonCode?: string | undefined; exemptionReason?: string | undefined }[];
  billingReferenceId?: string | undefined;
  noteReason?: string | undefined;
  paymentMeansCode?: string | undefined;
}

export class DomainError extends Error {
  constructor(public readonly code: string, public readonly httpStatus: number, message: string, public readonly details?: unknown) {
    super(message);
    this.name = "DomainError";
  }
}

const PREFIX: Record<InvoiceKind, string> = { invoice: "INV", credit_note: "CRN", debit_note: "DBN" };

export class InvoicingService {
  constructor(
    private readonly store: Store,
    private readonly submitter: ZatcaSubmitter,
    private readonly secretsKey: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async issue(tenantId: string, cmd: IssueInvoiceCommand): Promise<InvoiceRecord> {
    const now = this.clock();
    const sub = await this.store.getSubscription(tenantId);
    if (!sub) throw new DomainError("NO_SUBSCRIPTION", 402, "No subscription");
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const used = await this.store.countInvoicesSince(tenantId, monthStart);
    const ent = checkEntitlement(sub, now, { feature: "einvoicing", invoicesThisMonth: used });
    if (!ent.ok) throw new DomainError(`ENTITLEMENT_${ent.reason.toUpperCase()}`, 402, "Plan does not allow this action");

    const tenant = await this.store.getTenant(tenantId);
    const egs = await this.store.getActiveEgs(tenantId);
    if (!tenant) throw new DomainError("NOT_FOUND", 404, "Tenant not found");
    if (!egs?.certificate || !egs.privateKeyEnc || !egs.csidSecretEnc) {
      throw new DomainError("EGS_NOT_ONBOARDED", 409, "E-invoicing unit is not onboarded with ZATCA yet");
    }
    // A compliance CSID only reaches ZATCA's compliance-check endpoint: nothing is reported or
    // cleared. Acceptable for sandbox/simulation testing, never for real production invoices.
    // شهادة الامتثال لا تُبلغ الهيئة فعلياً: لا إصدار فواتير إنتاج قبل تفعيل شهادة الإنتاج.
    if (egs.status === "COMPLIANCE" && egs.environment === "production") {
      throw new DomainError("EGS_NOT_ACTIVE", 409, "Activate the production CSID before issuing invoices");
    }
    const privateKeyPem = decryptSecret(egs.privateKeyEnc, this.secretsKey);
    const lines = cmd.lines.map((l) => ({
      name: l.name, quantity: l.quantity, unitPrice: l.unitPrice as Halalas, category: l.category,
      ...(l.discount ? { discount: l.discount as Halalas } : {}),
      ...(l.exemptionReasonCode ? { exemptionReasonCode: l.exemptionReasonCode } : {}),
      ...(l.exemptionReason ? { exemptionReason: l.exemptionReason } : {}),
    }));
    const totals = computeVatTotals(lines);
    let signed: ReturnType<typeof signInvoice> | undefined;

    const record = await this.store.issueInvoice(tenantId, egs.id, (ctx) => {
      const input: InvoiceInput = {
        profile: cmd.profile, kind: cmd.kind,
        id: `${PREFIX[cmd.kind]}-${ctx.egs.id.slice(0, 4).toUpperCase()}-${String(ctx.icv).padStart(7, "0")}`,
        uuid: randomUUID(), issuedAt: now, icv: ctx.icv, previousInvoiceHash: ctx.previousInvoiceHash,
        seller: {
          registrationName: tenant.legalNameAr, vatNumber: tenant.vatNumber,
          ...(tenant.crNumber ? { otherId: { scheme: "CRN" as const, value: tenant.crNumber } } : {}),
          address: { ...tenant.address, countryCode: "SA" },
        },
        ...(cmd.buyer ? { buyer: { registrationName: cmd.buyer.registrationName, ...(cmd.buyer.vatNumber ? { vatNumber: cmd.buyer.vatNumber } : {}), ...(cmd.buyer.address ? { address: cmd.buyer.address } : {}) } } : {}),
        lines,
        ...(cmd.billingReferenceId ? { billingReferenceId: cmd.billingReferenceId } : {}),
        ...(cmd.noteReason ? { noteReason: cmd.noteReason } : {}),
        ...(cmd.paymentMeansCode ? { paymentMeansCode: cmd.paymentMeansCode } : {}),
      };
      signed = signInvoice(input, { privateKeyPem, certificate: egs.certificate ?? "" }, now);
      return {
        number: input.id, uuid: input.uuid, profile: input.profile, kind: input.kind, icv: ctx.icv, invoiceHash: signed.invoiceHash,
        previousHash: ctx.previousInvoiceHash, billingReference: cmd.billingReferenceId ?? null, noteReason: cmd.noteReason ?? null,
        totalExclVat: totals.totalExclVat, totalVat: totals.totalVat, totalInclVat: totals.totalInclVat, xml: signed.xml, qr: signed.qr,
        issuedAt: now, customer: cmd.buyer ? { registrationName: cmd.buyer.registrationName, vatNumber: cmd.buyer.vatNumber ?? null } : null,
        lines: totals.lines.map((r, i) => {
          const src = cmd.lines[i]!;
          return {
            name: src.name, quantity: src.quantity, unitCode: "PCE", unitPrice: src.unitPrice, discount: src.discount ?? 0, category: r.category,
            vatRateBp: r.vatRateBp, exemptionReasonCode: src.exemptionReasonCode ?? null, netAmount: r.netAmount, vatAmount: r.vatAmount,
          };
        }),
      };
    });
    if (!signed) throw new Error("signing did not run");

    // Submit after the chain is committed: a ZATCA outage must not block issuance (simplified
    // invoices have 24h to be reported); failures become PENDING_RETRY for the retry worker.
    let status: InvoiceStatus;
    let response: unknown;
    let clearedXml: string | undefined;
    try {
      const res = await this.submitter.submit(egs, decryptSecret(egs.csidSecretEnc, this.secretsKey), cmd.profile === "standard" ? "clear" : "report", {
        invoiceHash: signed.invoiceHash, uuid: signed.uuid, xml: signed.xml,
      });
      response = res;
      status = res.errors.length > 0 || res.httpStatus === 400 ? "REJECTED" : cmd.profile === "standard" ? "CLEARED" : "REPORTED";
      if (res.clearedInvoice) clearedXml = Buffer.from(res.clearedInvoice, "base64").toString("utf8");
    } catch (e) {
      status = "PENDING_RETRY";
      response = { error: e instanceof Error ? e.message : "submission failed" };
    }
    await this.store.updateInvoiceSubmission(tenantId, record.id, status, response, clearedXml);
    return { ...record, status, zatcaResponse: response };
  }
}
