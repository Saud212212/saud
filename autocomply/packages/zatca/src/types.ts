import type { Halalas, VatCategory } from "@autocomply/compliance-core";

/**
 * Domain types for ZATCA Phase 2 (Fatoora) e-invoices.
 * أنواع بيانات الفاتورة الإلكترونية – المرحلة الثانية.
 */

/** standard = B2B tax invoice (clearance), simplified = B2C (reporting within 24h). */
export type InvoiceProfile = "standard" | "simplified";
export type InvoiceKind = "invoice" | "credit_note" | "debit_note";

export interface Address {
  readonly street: string;
  readonly buildingNumber: string;
  readonly plotIdentification?: string;
  readonly citySubdivision: string;
  readonly city: string;
  readonly postalZone: string;
  /** ISO 3166-1 alpha-2. / رمز الدولة. */
  readonly countryCode: string;
}

export interface Party {
  readonly registrationName: string;
  readonly vatNumber?: string;
  /** Other identifier, e.g. { scheme: "CRN", value: "1010010000" }. / معرّف آخر كالسجل التجاري. */
  readonly otherId?: { readonly scheme: "CRN" | "MOM" | "MLS" | "700" | "SAG" | "NAT" | "GCC" | "IQA" | "PAS" | "OTH"; readonly value: string };
  readonly address?: Address;
}

export interface InvoiceLineInput {
  readonly name: string;
  readonly quantity: number;
  /** UN/ECE rec 20 unit code; default PCE. / وحدة القياس. */
  readonly unitCode?: string;
  readonly unitPrice: Halalas;
  readonly discount?: Halalas;
  readonly category: VatCategory;
  readonly exemptionReasonCode?: string;
  readonly exemptionReason?: string;
}

export interface InvoiceInput {
  readonly profile: InvoiceProfile;
  readonly kind: InvoiceKind;
  /** Human invoice number (unique per seller). / رقم الفاتورة. */
  readonly id: string;
  readonly uuid: string;
  readonly issuedAt: Date;
  /** Invoice counter value (ICV), strictly increasing per EGS unit. / عداد الفواتير. */
  readonly icv: number;
  /** Previous invoice hash (base64). / تجزئة الفاتورة السابقة. */
  readonly previousInvoiceHash: string;
  readonly seller: Party & { readonly vatNumber: string; readonly address: Address };
  readonly buyer?: Party;
  readonly lines: readonly InvoiceLineInput[];
  /** Required for credit/debit notes: the original invoice number. / رقم الفاتورة الأصلية. */
  readonly billingReferenceId?: string;
  /** Required for credit/debit notes: reason for issuance. / سبب الإشعار. */
  readonly noteReason?: string;
  /** UNCL4461 payment means code (10 cash, 30 credit transfer, 42 bank account, 48 card). */
  readonly paymentMeansCode?: string;
  readonly supplyDate?: Date;
}

/** EGS (e-invoice generation solution) signing material. / مواد التوقيع لوحدة إصدار الفواتير. */
export interface SigningMaterial {
  /** PKCS#8 PEM of the secp256k1 private key. */
  readonly privateKeyPem: string;
  /** PEM or bare base64 of the CSID certificate issued by ZATCA. */
  readonly certificate: string;
}

export interface SignedInvoice {
  readonly xml: string;
  /** Base64 SHA-256 of the canonical invoice (becomes the next PIH). / تجزئة الفاتورة. */
  readonly invoiceHash: string;
  /** Base64 TLV QR payload. / محتوى رمز QR. */
  readonly qr: string;
  readonly signatureValue: string;
  readonly uuid: string;
  readonly icv: number;
}
