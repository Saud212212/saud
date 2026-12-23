import { randomUUID } from "node:crypto";
import { fromSar } from "@autocomply/compliance-core";
import { certificateBody, GENESIS, signInvoice, type Csid, type InvoiceInput, type InvoiceKind, type InvoiceProfile, type SubmissionResult } from "@autocomply/zatca";
import { decryptSecret, encryptSecret } from "../crypto.js";
import type { ModulesStore } from "../store/modules-types.js";
import type { EgsRecord, Store } from "../store/types.js";
import { DomainError } from "./invoicing.js";

/**
 * Production activation (Fatoora onboarding steps 2–3): sign and submit one sample of every
 * document type the unit will issue to the compliance-check API, then exchange the compliance
 * CSID for the production CSID. Samples use their own chain and never touch real invoices.
 * تفعيل الإنتاج: إرسال نماذج لكل نوع مستند لفحص الامتثال، ثم استبدال شهادة الامتثال بشهادة الإنتاج.
 */
export interface ComplianceApi {
  complianceCheck(env: EgsRecord["environment"], csid: Csid, p: { invoiceHash: string; uuid: string; xml: string }): Promise<SubmissionResult>;
  requestProductionCsid(env: EgsRecord["environment"], complianceCsid: Csid): Promise<Csid>;
}

export interface SampleResult {
  profile: InvoiceProfile;
  kind: InvoiceKind;
  passed: boolean;
  errors: readonly { code: string; message: string }[];
}

export class ActivationService {
  constructor(private readonly store: Store, private readonly modules: ModulesStore, private readonly api: ComplianceApi, private readonly secretsKey: string) {}

  async activate(tenantId: string, profiles: readonly InvoiceProfile[], now: Date): Promise<{ samples: SampleResult[]; activated: boolean; egs: EgsRecord }> {
    const tenant = await this.store.getTenant(tenantId);
    const egs = await this.store.getActiveEgs(tenantId);
    if (!tenant || !egs) throw new DomainError("EGS_NOT_ONBOARDED", 409, "Onboard the unit with an OTP first");
    if (egs.status !== "COMPLIANCE") throw new DomainError("EGS_NOT_IN_COMPLIANCE", 409, `Unit is ${egs.status}`);
    const requestId = await this.modules.getComplianceRequestId(tenantId, egs.id);
    if (!egs.certificate || !egs.privateKeyEnc || !egs.csidSecretEnc || !requestId) throw new DomainError("EGS_INCOMPLETE", 409, "Compliance CSID data is missing; onboard again");

    const privateKeyPem = decryptSecret(egs.privateKeyEnc, this.secretsKey);
    const csid: Csid = { requestId, binarySecurityToken: Buffer.from(certificateBody(egs.certificate)).toString("base64"), secret: decryptSecret(egs.csidSecretEnc, this.secretsKey) };
    let chain = GENESIS;
    const samples: SampleResult[] = [];
    for (const profile of profiles) {
      let invoiceNumber = "";
      for (const kind of ["invoice", "credit_note", "debit_note"] as const) {
        const id = `SME-${profile === "standard" ? "S" : "B"}-${kind.slice(0, 3).toUpperCase()}-${chain.lastIcv + 1}`;
        const input: InvoiceInput = {
          profile, kind, id, uuid: randomUUID(), issuedAt: now, icv: chain.lastIcv + 1, previousInvoiceHash: chain.lastInvoiceHash,
          seller: { registrationName: tenant.legalNameAr, vatNumber: tenant.vatNumber, ...(tenant.crNumber ? { otherId: { scheme: "CRN" as const, value: tenant.crNumber } } : {}), address: { ...tenant.address, countryCode: "SA" } },
          ...(profile === "standard" ? { buyer: { registrationName: "Compliance Sample Buyer", vatNumber: "399999999900003", address: { street: "Sample", buildingNumber: "1111", citySubdivision: "Sample", city: "Riyadh", postalZone: "12222", countryCode: "SA" } } } : {}),
          lines: [{ name: "Compliance sample item", quantity: 1, unitPrice: fromSar("100.00"), category: "S" }],
          paymentMeansCode: "10",
          ...(kind !== "invoice" ? { billingReferenceId: invoiceNumber, noteReason: "Compliance check sample" } : {}),
        };
        const signed = signInvoice(input, { privateKeyPem, certificate: egs.certificate }, now);
        if (kind === "invoice") invoiceNumber = id;
        chain = { lastIcv: input.icv, lastInvoiceHash: signed.invoiceHash };
        const res = await this.api.complianceCheck(egs.environment, csid, { invoiceHash: signed.invoiceHash, uuid: input.uuid, xml: signed.xml });
        samples.push({ profile, kind, passed: res.errors.length === 0 && res.httpStatus !== 400, errors: res.errors.map((e) => ({ code: e.code, message: e.message })) });
      }
    }
    if (samples.some((s) => !s.passed)) return { samples, activated: false, egs };
    const prod = await this.api.requestProductionCsid(egs.environment, csid);
    const updated = await this.store.upsertEgs(tenantId, {
      id: egs.id, name: egs.name, environment: egs.environment, status: "ACTIVE",
      certificate: Buffer.from(prod.binarySecurityToken, "base64").toString("utf8"),
      privateKeyEnc: egs.privateKeyEnc, csidSecretEnc: encryptSecret(prod.secret, this.secretsKey),
    });
    return { samples, activated: true, egs: updated };
  }
}
