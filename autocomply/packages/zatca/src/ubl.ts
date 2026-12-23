import { computeVatTotals, isValidVatNumber, toSarString, type VatCategory } from "@autocomply/compliance-core";
import type { Address, InvoiceInput, Party } from "./types.js";
import { el, type XmlElement } from "./xml.js";

/**
 * UBL 2.1 invoice builder following the ZATCA XML Implementation Standard (KSA profile).
 * بناء مستند الفاتورة بصيغة UBL 2.1 وفق معيار الهيئة.
 */
export const NS = {
  invoice: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
  cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
  ext: "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2",
} as const;

const TYPE_CODE = { invoice: "388", credit_note: "381", debit_note: "383" } as const;
/** KSA-2 transaction code: 01 = standard, 02 = simplified, followed by 5 flag positions. */
const SUBTYPE = { standard: "0100000", simplified: "0200000" } as const;

const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Date/time parts in Asia/Riyadh (UTC+3, no DST). / التاريخ والوقت بتوقيت الرياض. */
export function riyadhDateTime(d: Date): { date: string; time: string } {
  const iso = new Date(d.getTime() + RIYADH_OFFSET_MS).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

const amt = (v: number) => toSarString(v);
const money = (name: string, v: number) => el(name, { currencyID: "SAR" }, amt(v));
const qty = (n: number) => String(Number(n.toFixed(6)));
const pct = (bp: number) => (bp / 100).toFixed(2);

/** Validation errors are collected instead of thrown one-by-one. / أخطاء التحقق. */
export class InvoiceValidationError extends Error {
  constructor(public readonly issues: readonly string[]) {
    super(`Invalid invoice: ${issues.join("; ")}`);
    this.name = "InvoiceValidationError";
  }
}

/**
 * Business-rule validation (subset of ZATCA BR-KSA rules relevant to inputs we accept).
 * التحقق من قواعد العمل الأساسية قبل التوليد.
 */
export function validateInvoice(inv: InvoiceInput): void {
  const issues: string[] = [];
  if (!isValidVatNumber(inv.seller.vatNumber)) issues.push("seller VAT number must be 15 digits starting and ending with 3");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(inv.uuid)) issues.push("uuid must be an RFC 4122 UUID");
  if (!Number.isInteger(inv.icv) || inv.icv < 1) issues.push("icv must be a positive integer");
  if (!inv.id.trim()) issues.push("invoice id is required");
  if (inv.lines.length === 0) issues.push("at least one line is required");
  if (!/^\d{5}$/.test(inv.seller.address.postalZone)) issues.push("seller postal code must be 5 digits");
  if (!/^\d{4}$/.test(inv.seller.address.buildingNumber)) issues.push("seller building number must be 4 digits");
  if (inv.profile === "standard") {
    if (!inv.buyer) issues.push("standard invoices require a buyer");
    else {
      if (!inv.buyer.address) issues.push("standard invoices require the buyer address");
      if (!inv.buyer.vatNumber && !inv.buyer.otherId) issues.push("buyer requires a VAT number or another identifier");
      if (inv.buyer.vatNumber && !isValidVatNumber(inv.buyer.vatNumber)) issues.push("buyer VAT number is invalid");
    }
  }
  if (inv.kind !== "invoice") {
    if (!inv.billingReferenceId) issues.push("credit/debit notes require billingReferenceId");
    if (!inv.noteReason) issues.push("credit/debit notes require noteReason");
  }
  for (const [i, l] of inv.lines.entries()) {
    if (!l.name.trim()) issues.push(`line ${i + 1}: name is required`);
    if (l.category !== "S" && !l.exemptionReasonCode) issues.push(`line ${i + 1}: category ${l.category} requires exemptionReasonCode`);
  }
  if (issues.length) throw new InvoiceValidationError(issues);
}

function address(a: Address): XmlElement {
  return el("cac:PostalAddress", [
    el("cbc:StreetName", a.street),
    el("cbc:BuildingNumber", a.buildingNumber),
    a.plotIdentification ? el("cbc:PlotIdentification", a.plotIdentification) : null,
    el("cbc:CitySubdivisionName", a.citySubdivision),
    el("cbc:CityName", a.city),
    el("cbc:PostalZone", a.postalZone),
    el("cac:Country", [el("cbc:IdentificationCode", a.countryCode)]),
  ]);
}

function party(wrapper: string, p: Party): XmlElement {
  return el(wrapper, [
    el("cac:Party", [
      p.otherId ? el("cac:PartyIdentification", [el("cbc:ID", { schemeID: p.otherId.scheme }, p.otherId.value)]) : null,
      p.address ? address(p.address) : null,
      el("cac:PartyTaxScheme", [p.vatNumber ? el("cbc:CompanyID", p.vatNumber) : null, el("cac:TaxScheme", [el("cbc:ID", "VAT")])]),
      el("cac:PartyLegalEntity", [el("cbc:RegistrationName", p.registrationName)]),
    ]),
  ]);
}

function taxCategory(name: string, category: VatCategory, rateBp: number, reasonCode?: string, reason?: string): XmlElement {
  return el(name, [
    el("cbc:ID", category),
    el("cbc:Percent", pct(rateBp)),
    reasonCode ? el("cbc:TaxExemptionReasonCode", reasonCode) : null,
    reason ? el("cbc:TaxExemptionReason", reason) : null,
    el("cac:TaxScheme", [el("cbc:ID", "VAT")]),
  ]);
}

export interface BuildOptions {
  /** Pre-rendered ext:UBLExtensions element (signature). Omitted for hashing. */
  readonly extensions?: XmlElement;
  /** Base64 QR payload; omitted for hashing. */
  readonly qr?: string;
  /** Include the cac:Signature reference element. Omitted for hashing. */
  readonly includeSignatureRef?: boolean;
}

/**
 * Build the invoice element tree. With no options this is exactly the form that is hashed
 * (UBLExtensions, cac:Signature and the QR reference removed).
 * بناء شجرة الفاتورة؛ بدون خيارات تُنتج الصيغة المستخدمة في التجزئة.
 */
export function buildInvoiceTree(inv: InvoiceInput, opts: BuildOptions = {}): XmlElement {
  validateInvoice(inv);
  const totals = computeVatTotals(inv.lines);
  const { date, time } = riyadhDateTime(inv.issuedAt);

  const invoiceLines = inv.lines.map((l, i) => {
    const r = totals.lines[i];
    if (!r) throw new Error("line mismatch");
    return el("cac:InvoiceLine", [
      el("cbc:ID", String(i + 1)),
      el("cbc:InvoicedQuantity", { unitCode: l.unitCode ?? "PCE" }, qty(l.quantity)),
      money("cbc:LineExtensionAmount", r.netAmount),
      l.discount
        ? el("cac:AllowanceCharge", [el("cbc:ChargeIndicator", "false"), el("cbc:AllowanceChargeReason", "discount"), money("cbc:Amount", l.discount)])
        : null,
      el("cac:TaxTotal", [money("cbc:TaxAmount", r.vatAmount), money("cbc:RoundingAmount", r.grossAmount)]),
      el("cac:Item", [el("cbc:Name", l.name), taxCategory("cac:ClassifiedTaxCategory", l.category, r.vatRateBp)]),
      el("cac:Price", [money("cbc:PriceAmount", l.unitPrice)]),
    ]);
  });

  const reasonsByCategory = new Map(inv.lines.map((l) => [l.category, l] as const));

  return el(
    "Invoice",
    { xmlns: NS.invoice, "xmlns:cac": NS.cac, "xmlns:cbc": NS.cbc, "xmlns:ext": NS.ext },
    [
      opts.extensions ?? null,
      el("cbc:ProfileID", "reporting:1.0"),
      el("cbc:ID", inv.id),
      el("cbc:UUID", inv.uuid),
      el("cbc:IssueDate", date),
      el("cbc:IssueTime", time),
      el("cbc:InvoiceTypeCode", { name: SUBTYPE[inv.profile] }, TYPE_CODE[inv.kind]),
      el("cbc:DocumentCurrencyCode", "SAR"),
      el("cbc:TaxCurrencyCode", "SAR"),
      inv.billingReferenceId ? el("cac:BillingReference", [el("cac:InvoiceDocumentReference", [el("cbc:ID", inv.billingReferenceId)])]) : null,
      el("cac:AdditionalDocumentReference", [el("cbc:ID", "ICV"), el("cbc:UUID", String(inv.icv))]),
      el("cac:AdditionalDocumentReference", [
        el("cbc:ID", "PIH"),
        el("cac:Attachment", [el("cbc:EmbeddedDocumentBinaryObject", { mimeCode: "text/plain" }, inv.previousInvoiceHash)]),
      ]),
      opts.qr
        ? el("cac:AdditionalDocumentReference", [
            el("cbc:ID", "QR"),
            el("cac:Attachment", [el("cbc:EmbeddedDocumentBinaryObject", { mimeCode: "text/plain" }, opts.qr)]),
          ])
        : null,
      opts.includeSignatureRef
        ? el("cac:Signature", [
            el("cbc:ID", "urn:oasis:names:specification:ubl:signature:Invoice"),
            el("cbc:SignatureMethod", "urn:oasis:names:specification:ubl:dsig:enveloped:xades"),
          ])
        : null,
      party("cac:AccountingSupplierParty", inv.seller),
      party("cac:AccountingCustomerParty", inv.buyer ?? { registrationName: "" }),
      inv.profile === "standard" || inv.supplyDate
        ? el("cac:Delivery", [el("cbc:ActualDeliveryDate", riyadhDateTime(inv.supplyDate ?? inv.issuedAt).date)])
        : null,
      el("cac:PaymentMeans", [
        el("cbc:PaymentMeansCode", inv.paymentMeansCode ?? "10"),
        inv.kind !== "invoice" && inv.noteReason ? el("cbc:InstructionNote", inv.noteReason) : null,
      ]),
      el("cac:TaxTotal", [money("cbc:TaxAmount", totals.totalVat)]),
      el("cac:TaxTotal", [
        money("cbc:TaxAmount", totals.totalVat),
        ...totals.breakdown.map((b) => {
          const src = reasonsByCategory.get(b.category);
          return el("cac:TaxSubtotal", [
            money("cbc:TaxableAmount", b.taxableAmount),
            money("cbc:TaxAmount", b.taxAmount),
            taxCategory("cac:TaxCategory", b.category, b.rateBp, src?.exemptionReasonCode, src?.exemptionReason),
          ]);
        }),
      ]),
      el("cac:LegalMonetaryTotal", [
        money("cbc:LineExtensionAmount", totals.totalExclVat),
        money("cbc:TaxExclusiveAmount", totals.totalExclVat),
        money("cbc:TaxInclusiveAmount", totals.totalInclVat),
        money("cbc:AllowanceTotalAmount", 0),
        money("cbc:PrepaidAmount", 0),
        money("cbc:PayableAmount", totals.totalInclVat),
      ]),
      ...invoiceLines,
    ],
  );
}
