import { encodeTlv, decodeTlv } from "./tlv.js";

/**
 * ZATCA QR payload. Tags 1–5 are required for every invoice (Phase 1); tags 6–9 are added in
 * Phase 2: 6 invoice hash, 7 ECDSA signature, 8 public key, 9 CA signature of the stamp cert
 * (simplified invoices only).
 * محتوى رمز QR: الحقول 1–5 للمرحلة الأولى، و6–9 للمرحلة الثانية.
 */
export interface QrInput {
  readonly sellerName: string;
  readonly vatNumber: string;
  /** "YYYY-MM-DDTHH:mm:ss" matching IssueDate + IssueTime. */
  readonly timestamp: string;
  /** Invoice total incl. VAT, "1150.00". */
  readonly totalWithVat: string;
  readonly vatTotal: string;
  readonly invoiceHash?: string;
  readonly signature?: string;
  readonly publicKey?: Uint8Array;
  readonly certificateSignature?: Uint8Array;
}

/** Build the base64 TLV payload. / توليد محتوى QR بترميز Base64. */
export function buildQr(q: QrInput): string {
  const fields = [
    { tag: 1, value: q.sellerName },
    { tag: 2, value: q.vatNumber },
    { tag: 3, value: q.timestamp },
    { tag: 4, value: q.totalWithVat },
    { tag: 5, value: q.vatTotal },
  ];
  if (q.invoiceHash) fields.push({ tag: 6, value: q.invoiceHash });
  if (q.signature) fields.push({ tag: 7, value: q.signature });
  const bin: { tag: number; value: Uint8Array }[] = [];
  if (q.publicKey) bin.push({ tag: 8, value: q.publicKey });
  if (q.certificateSignature) bin.push({ tag: 9, value: q.certificateSignature });
  return encodeTlv([...fields, ...bin]).toString("base64");
}

/** Decode a QR payload into a tag→value map (text for tags 1–7). / قراءة محتوى QR. */
export function readQr(base64: string): Record<number, string | Buffer> {
  const out: Record<number, string | Buffer> = {};
  for (const f of decodeTlv(Buffer.from(base64, "base64"))) out[f.tag] = f.tag <= 7 ? f.value.toString("utf8") : f.value;
  return out;
}
