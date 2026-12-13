/**
 * OpenSSL config for the ZATCA onboarding CSR (secp256k1 key, custom SAN dirName fields).
 * Generate with:
 *   openssl ecparam -name secp256k1 -genkey -noout -out egs.key
 *   openssl req -new -sha256 -key egs.key -config csr.cnf -out egs.csr
 * Then base64-encode the PEM CSR and POST it to /compliance with the OTP from the Fatoora portal.
 * إعدادات إنشاء طلب الشهادة (CSR) لتسجيل وحدة إصدار الفواتير.
 */
export type ZatcaEnvironment = "sandbox" | "simulation" | "production";

export interface CsrInput {
  readonly environment: ZatcaEnvironment;
  /** Common name, e.g. "TST-886431145-399999999900003". */
  readonly commonName: string;
  /** EGS serial "1-Solution|2-Model|3-SerialNo". */
  readonly egsSerial: string;
  readonly organizationIdentifier: string; // 15-digit VAT number
  readonly organizationUnit: string; // branch name, or 10-digit TIN for VAT groups
  readonly organizationName: string;
  readonly countryCode: string;
  /** 4-digit flags: 1000 standard only, 0100 simplified only, 1100 both. */
  readonly invoiceType: "1000" | "0100" | "1100";
  readonly location: string;
  readonly industry: string;
}

const TEMPLATE_NAME: Record<ZatcaEnvironment, string> = {
  sandbox: "TSTZATCA-Code-Signing",
  simulation: "PREZATCA-Code-Signing",
  production: "ZATCA-Code-Signing",
};

const safe = (v: string) => {
  if (/[\r\n=]/.test(v)) throw new Error(`Invalid CSR field value: ${v}`);
  return v;
};

/** Render the openssl config text. / إنشاء ملف إعدادات OpenSSL. */
export function buildCsrConfig(i: CsrInput): string {
  return [
    "oid_section = OIDs",
    "[ OIDs ]",
    "certificateTemplateName = 1.3.6.1.4.1.311.20.2",
    "[ req ]",
    "default_bits = 2048",
    "emailAddress = noreply@example.invalid",
    "req_extensions = v3_req",
    "x509_extensions = v3_ca",
    "prompt = no",
    "default_md = sha256",
    "distinguished_name = dn",
    "[ v3_req ]",
    "basicConstraints = CA:FALSE",
    "keyUsage = digitalSignature, nonRepudiation, keyEncipherment",
    `1.3.6.1.4.1.311.20.2 = ASN1:PRINTABLESTRING:${TEMPLATE_NAME[i.environment]}`,
    "subjectAltName = dirName:alt_names",
    "[ dn ]",
    `CN = ${safe(i.commonName)}`,
    `C = ${safe(i.countryCode)}`,
    `OU = ${safe(i.organizationUnit)}`,
    `O = ${safe(i.organizationName)}`,
    "[ alt_names ]",
    `SN = ${safe(i.egsSerial)}`,
    `UID = ${safe(i.organizationIdentifier)}`,
    `title = ${safe(i.invoiceType)}`,
    `registeredAddress = ${safe(i.location)}`,
    `businessCategory = ${safe(i.industry)}`,
    "",
  ].join("\n");
}
