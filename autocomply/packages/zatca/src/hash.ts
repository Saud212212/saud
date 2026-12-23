import { createHash } from "node:crypto";

/**
 * PIH for the very first invoice of an EGS unit: base64 of the hex SHA-256 of "0", as mandated
 * by the ZATCA developer guide.
 * قيمة التجزئة السابقة للفاتورة الأولى.
 */
export const INITIAL_PIH = Buffer.from(createHash("sha256").update("0").digest("hex")).toString("base64");

/** Base64 of the binary SHA-256 digest (ZATCA "invoice hash"). / تجزئة الفاتورة. */
export function sha256Base64(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("base64");
}

/** Base64 of the hex SHA-256 digest (used for XAdES cert & signed-properties digests). */
export function sha256HexBase64(data: string | Uint8Array): string {
  return Buffer.from(createHash("sha256").update(data).digest("hex")).toString("base64");
}
