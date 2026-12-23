import { X509Certificate } from "node:crypto";

/**
 * Certificate helpers for the ZATCA CSID (an X.509 cert on secp256k1).
 * أدوات شهادة ختم التشفير الصادرة من الهيئة.
 */

/** Strip PEM armour, returning the bare base64 body. / إزالة ترويسة PEM. */
export function certificateBody(cert: string): string {
  return cert.replace(/-----(BEGIN|END) CERTIFICATE-----/g, "").replace(/\s+/g, "");
}

export function toPem(cert: string): string {
  const body = certificateBody(cert);
  return `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/g)?.join("\n") ?? ""}\n-----END CERTIFICATE-----\n`;
}

function readLength(der: Buffer, offset: number): { length: number; headerLen: number } {
  const first = der[offset];
  if (first === undefined) throw new Error("DER truncated");
  if (first < 0x80) return { length: first, headerLen: 1 };
  const n = first & 0x7f;
  if (n === 0 || n > 4) throw new Error("Unsupported DER length");
  let length = 0;
  for (let i = 1; i <= n; i++) {
    const b = der[offset + i];
    if (b === undefined) throw new Error("DER truncated");
    length = length * 256 + b;
  }
  return { length, headerLen: 1 + n };
}

/** Return [start, end) of each direct child TLV inside a constructed DER value. */
function children(der: Buffer, start: number, end: number): { tag: number; valueStart: number; valueEnd: number }[] {
  const out: { tag: number; valueStart: number; valueEnd: number }[] = [];
  let i = start;
  while (i < end) {
    const tag = der[i];
    if (tag === undefined) throw new Error("DER truncated");
    const { length, headerLen } = readLength(der, i + 1);
    const valueStart = i + 1 + headerLen;
    out.push({ tag, valueStart, valueEnd: valueStart + length });
    i = valueStart + length;
  }
  return out;
}

export interface CertificateInfo {
  readonly body: string;
  /** DER SubjectPublicKeyInfo of the cert's key (QR tag 8). */
  readonly publicKeyDer: Buffer;
  /** Raw signature bytes of the certificate, i.e. ZATCA CA's signature (QR tag 9). */
  readonly signature: Buffer;
  /** Issuer in "CN=..., DC=..." form for xades:IssuerSerial. */
  readonly issuerName: string;
  /** Serial number in decimal for xades:IssuerSerial. */
  readonly serialNumberDecimal: string;
}

/**
 * Parse the fields ZATCA needs from a certificate.
 * استخراج الحقول المطلوبة من الشهادة.
 */
export function parseCertificate(cert: string): CertificateInfo {
  const body = certificateBody(cert);
  const der = Buffer.from(body, "base64");
  const x509 = new X509Certificate(der);
  // Certificate ::= SEQUENCE { tbsCertificate, signatureAlgorithm, signatureValue BIT STRING }
  const outer = children(der, 0, der.length)[0];
  if (!outer || outer.tag !== 0x30) throw new Error("Invalid certificate DER");
  const parts = children(der, outer.valueStart, outer.valueEnd);
  const sig = parts[2];
  if (!sig || sig.tag !== 0x03) throw new Error("Certificate signature BIT STRING not found");
  // Skip the "unused bits" byte of the BIT STRING.
  const signature = der.subarray(sig.valueStart + 1, sig.valueEnd);
  const publicKeyDer = x509.publicKey.export({ type: "spki", format: "der" });
  const issuerName = x509.issuer.split("\n").filter(Boolean).reverse().join(", ");
  return {
    body,
    publicKeyDer: Buffer.from(publicKeyDer),
    signature: Buffer.from(signature),
    issuerName,
    serialNumberDecimal: BigInt(`0x${x509.serialNumber}`).toString(10),
  };
}
