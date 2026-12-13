import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { computeVatTotals, toSarString } from "@autocomply/compliance-core";
import { parseCertificate } from "./certificate.js";
import { sha256Base64, sha256HexBase64 } from "./hash.js";
import { buildQr } from "./qr.js";
import type { InvoiceInput, SignedInvoice, SigningMaterial } from "./types.js";
import { buildInvoiceTree, riyadhDateTime } from "./ubl.js";
import { el, serialize, type XmlElement } from "./xml.js";

/**
 * XAdES-B-B enveloped signature + QR stamping for ZATCA Phase 2.
 * توقيع الفاتورة (XAdES) وإنشاء رمز QR للمرحلة الثانية.
 *
 * IMPORTANT: before go-live, validate output with the official ZATCA SDK (`fatoora -validate`)
 * and the compliance-check API. The signed-properties digest in particular is whitespace sensitive.
 * مهم: يجب التحقق من المخرجات بأداة الهيئة الرسمية قبل التشغيل الفعلي.
 */

const DS = "http://www.w3.org/2000/09/xmldsig#";
const XADES = "http://uri.etsi.org/01903/v1.3.2#";
const SHA256 = "http://www.w3.org/2001/04/xmlenc#sha256";

/** Canonical invoice hash (what goes in the PIH chain and QR tag 6). / تجزئة الفاتورة القانونية. */
export function computeInvoiceHash(inv: InvoiceInput): string {
  return sha256Base64(serialize(buildInvoiceTree(inv)));
}

function signedProperties(signingTime: string, certDigest: string, issuer: string, serial: string, withNs: boolean): XmlElement {
  return el("xades:SignedProperties", { ...(withNs ? { "xmlns:xades": XADES, "xmlns:ds": DS } : {}), Id: "xadesSignedProperties" }, [
    el("xades:SignedSignatureProperties", [
      el("xades:SigningTime", signingTime),
      el("xades:SigningCertificate", [
        el("xades:Cert", [
          el("xades:CertDigest", [el("ds:DigestMethod", { Algorithm: SHA256 }, []), el("ds:DigestValue", certDigest)]),
          el("xades:IssuerSerial", [el("ds:X509IssuerName", issuer), el("ds:X509SerialNumber", serial)]),
        ]),
      ]),
    ]),
  ]);
}

/**
 * Sign an invoice: hash → ECDSA signature → XAdES block → QR → final XML.
 * توقيع الفاتورة كاملة وإرجاع المستند النهائي مع التجزئة ورمز QR.
 */
export function signInvoice(inv: InvoiceInput, material: SigningMaterial, now: Date = new Date()): SignedInvoice {
  const cert = parseCertificate(material.certificate);
  const key = createPrivateKey(material.privateKeyPem);
  const invoiceHash = computeInvoiceHash(inv);
  const signatureValue = sign("sha256", Buffer.from(invoiceHash, "base64"), key).toString("base64");

  const certDigest = sha256HexBase64(cert.body);
  const signingTime = new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 19);
  const propsForDigest = serialize(signedProperties(signingTime, certDigest, cert.issuerName, cert.serialNumberDecimal, true));
  const propsDigest = sha256HexBase64(propsForDigest);

  const xpath = (expr: string) =>
    el("ds:Transform", { Algorithm: "http://www.w3.org/TR/1999/REC-xpath-19991116" }, [el("ds:XPath", expr)]);
  const extensions = el("ext:UBLExtensions", [
    el("ext:UBLExtension", [
      el("ext:ExtensionURI", "urn:oasis:names:specification:ubl:dsig:enveloped:xades"),
      el("ext:ExtensionContent", [
        el(
          "sig:UBLDocumentSignatures",
          {
            "xmlns:sig": "urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2",
            "xmlns:sac": "urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2",
            "xmlns:sbc": "urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2",
          },
          [
            el("sac:SignatureInformation", [
              el("cbc:ID", "urn:oasis:names:specification:ubl:signature:1"),
              el("sbc:ReferencedSignatureID", "urn:oasis:names:specification:ubl:signature:Invoice"),
              el("ds:Signature", { "xmlns:ds": DS, Id: "signature" }, [
                el("ds:SignedInfo", [
                  el("ds:CanonicalizationMethod", { Algorithm: "http://www.w3.org/2006/12/xml-c14n11" }, []),
                  el("ds:SignatureMethod", { Algorithm: "http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256" }, []),
                  el("ds:Reference", { Id: "invoiceSignedData", URI: "" }, [
                    el("ds:Transforms", [
                      xpath("not(//ancestor-or-self::ext:UBLExtensions)"),
                      xpath("not(//ancestor-or-self::cac:Signature)"),
                      xpath("not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])"),
                      el("ds:Transform", { Algorithm: "http://www.w3.org/2006/12/xml-c14n11" }, []),
                    ]),
                    el("ds:DigestMethod", { Algorithm: SHA256 }, []),
                    el("ds:DigestValue", invoiceHash),
                  ]),
                  el("ds:Reference", { Type: "http://www.w3.org/2000/09/xmldsig#SignatureProperties", URI: "#xadesSignedProperties" }, [
                    el("ds:DigestMethod", { Algorithm: SHA256 }, []),
                    el("ds:DigestValue", propsDigest),
                  ]),
                ]),
                el("ds:SignatureValue", signatureValue),
                el("ds:KeyInfo", [el("ds:X509Data", [el("ds:X509Certificate", cert.body)])]),
                el("ds:Object", [
                  el("xades:QualifyingProperties", { "xmlns:xades": XADES, Target: "signature" }, [
                    signedProperties(signingTime, certDigest, cert.issuerName, cert.serialNumberDecimal, false),
                  ]),
                ]),
              ]),
            ]),
          ],
        ),
      ]),
    ]),
  ]);

  const totals = computeVatTotals(inv.lines);
  const { date, time } = riyadhDateTime(inv.issuedAt);
  const qr = buildQr({
    sellerName: inv.seller.registrationName,
    vatNumber: inv.seller.vatNumber,
    timestamp: `${date}T${time}`,
    totalWithVat: toSarString(totals.totalInclVat),
    vatTotal: toSarString(totals.totalVat),
    invoiceHash,
    signature: signatureValue,
    publicKey: cert.publicKeyDer,
    ...(inv.profile === "simplified" ? { certificateSignature: cert.signature } : {}),
  });

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${serialize(buildInvoiceTree(inv, { extensions, qr, includeSignatureRef: true }))}`;
  return { xml, invoiceHash, qr, signatureValue, uuid: inv.uuid, icv: inv.icv };
}

/**
 * Verify an invoice signature against a certificate (used in tests and for incoming invoices).
 * التحقق من صحة توقيع فاتورة.
 */
export function verifyInvoiceSignature(invoiceHash: string, signatureValue: string, certificate: string): boolean {
  const { publicKeyDer } = parseCertificate(certificate);
  const pub = createPublicKey({ key: publicKeyDer, format: "der", type: "spki" });
  return verify("sha256", Buffer.from(invoiceHash, "base64"), pub, Buffer.from(signatureValue, "base64"));
}

/**
 * Strip the parts excluded from hashing out of a signed XML (for re-verification of stored XML).
 * إزالة الأجزاء المستثناة من التجزئة لإعادة التحقق من مستند محفوظ.
 */
export function stripForHash(signedXml: string): string {
  return signedXml
    .replace(/^<\?xml[^>]*\?>\s*/, "")
    .replace(/<ext:UBLExtensions>[\s\S]*?<\/ext:UBLExtensions>/, "")
    .replace(/<cac:Signature>[\s\S]*?<\/cac:Signature>/, "")
    .replace(/<cac:AdditionalDocumentReference><cbc:ID>QR<\/cbc:ID>[\s\S]*?<\/cac:AdditionalDocumentReference>/, "");
}
