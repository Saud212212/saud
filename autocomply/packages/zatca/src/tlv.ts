/**
 * TLV (Tag-Length-Value) encoding used by the ZATCA QR code.
 * Each field: 1-byte tag, 1-byte length, value bytes. Values longer than 255 bytes are invalid.
 * ترميز TLV المستخدم في رمز الاستجابة السريعة للفاتورة.
 */
export interface TlvField {
  readonly tag: number;
  readonly value: Uint8Array | string;
}

/** Encode fields to a TLV byte buffer. / ترميز الحقول. */
export function encodeTlv(fields: readonly TlvField[]): Buffer {
  const parts: Buffer[] = [];
  for (const f of fields) {
    if (!Number.isInteger(f.tag) || f.tag < 1 || f.tag > 255) throw new RangeError(`Invalid TLV tag ${f.tag}`);
    const value = typeof f.value === "string" ? Buffer.from(f.value, "utf8") : Buffer.from(f.value);
    if (value.length > 255) throw new RangeError(`TLV tag ${f.tag} value too long (${value.length} bytes)`);
    parts.push(Buffer.from([f.tag, value.length]), value);
  }
  return Buffer.concat(parts);
}

/** Decode a TLV buffer back to fields (raw bytes). / فك الترميز. */
export function decodeTlv(buf: Uint8Array): { tag: number; value: Buffer }[] {
  const out: { tag: number; value: Buffer }[] = [];
  let i = 0;
  while (i < buf.length) {
    const tag = buf[i];
    const len = buf[i + 1];
    if (tag === undefined || len === undefined || i + 2 + len > buf.length) throw new Error("Malformed TLV");
    out.push({ tag, value: Buffer.from(buf.subarray(i + 2, i + 2 + len)) });
    i += 2 + len;
  }
  return out;
}
