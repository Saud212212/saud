import { describe, expect, it, vi } from "vitest";
import { fromSar } from "@autocomply/compliance-core";
import {
  GENESIS, INITIAL_PIH, InvoiceValidationError, ZatcaClient, advance, buildCsrConfig, buildQr, computeInvoiceHash,
  decodeTlv, encodeTlv, nextLink, parseCertificate, readQr, sha256Base64, signInvoice, stripForHash,
  verifyInvoiceSignature, type InvoiceInput,
} from "../src/index.js";
import { TEST_CERTIFICATE_PEM, TEST_PRIVATE_KEY_PEM } from "./fixtures/test-egs.js";

const seller = {
  registrationName: "شركة الامتثال المحدودة",
  vatNumber: "399999999900003",
  otherId: { scheme: "CRN" as const, value: "1010010000" },
  address: { street: "طريق الملك فهد", buildingNumber: "1234", citySubdivision: "العليا", city: "الرياض", postalZone: "12345", countryCode: "SA" },
};

const base = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({
  profile: "simplified",
  kind: "invoice",
  id: "INV-0001",
  uuid: "3cf5ee18-ee25-44ea-a444-2c37ba7f28be",
  issuedAt: new Date("2026-12-01T09:30:00Z"),
  icv: 1,
  previousInvoiceHash: INITIAL_PIH,
  seller,
  lines: [
    { name: "اشتراك شهري", quantity: 1, unitPrice: fromSar("299.00"), category: "S" },
    { name: "Training & <setup>", quantity: 2, unitPrice: fromSar("50.00"), discount: fromSar("10.00"), category: "S" },
  ],
  ...over,
});

const material = { privateKeyPem: TEST_PRIVATE_KEY_PEM, certificate: TEST_CERTIFICATE_PEM };

describe("TLV", () => {
  it("round-trips UTF-8 Arabic values", () => {
    const buf = encodeTlv([{ tag: 1, value: "شركة" }, { tag: 2, value: "300000000000003" }]);
    const fields = decodeTlv(buf);
    expect(fields[0]?.value.toString("utf8")).toBe("شركة");
    expect(fields[1]?.value.length).toBe(15);
  });
  it("matches the canonical ZATCA phase-1 example encoding", () => {
    // Tag 1 "Bobs Records" -> 01 0C 42 6F ...
    expect(encodeTlv([{ tag: 1, value: "Bobs Records" }]).subarray(0, 3)).toEqual(Buffer.from([1, 12, 0x42]));
  });
  it("rejects values longer than 255 bytes", () => {
    expect(() => encodeTlv([{ tag: 1, value: "x".repeat(256) }])).toThrow();
  });
});

describe("PIH genesis", () => {
  it("is base64(hex(sha256('0')))", () => {
    expect(INITIAL_PIH).toBe("NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==");
  });
});

describe("certificate parsing", () => {
  it("extracts public key, CA signature, issuer and decimal serial", () => {
    const c = parseCertificate(TEST_CERTIFICATE_PEM);
    expect(c.publicKeyDer.length).toBe(88); // secp256k1 SPKI
    expect(c.signature[0]).toBe(0x30); // DER ECDSA signature sequence
    expect(c.issuerName).toContain("CN=AutoComply TEST ONLY EGS");
    expect(c.serialNumberDecimal).toMatch(/^\d+$/);
  });
});

describe("UBL validation", () => {
  it("rejects a standard invoice without buyer and a credit note without reference", () => {
    expect(() => computeInvoiceHash(base({ profile: "standard" }))).toThrow(InvoiceValidationError);
    expect(() => computeInvoiceHash(base({ kind: "credit_note" }))).toThrow(/billingReferenceId/);
  });
  it("rejects an invalid seller VAT number", () => {
    expect(() => computeInvoiceHash(base({ seller: { ...seller, vatNumber: "123" } }))).toThrow(/VAT/);
  });
});

describe("signing", () => {
  const signed = signInvoice(base(), material, new Date("2026-12-01T09:30:05Z"));

  it("produces a hash equal to the hash of the stripped signed XML", () => {
    expect(sha256Base64(stripForHash(signed.xml))).toBe(signed.invoiceHash);
  });

  it("produces a verifiable ECDSA signature", () => {
    expect(verifyInvoiceSignature(signed.invoiceHash, signed.signatureValue, TEST_CERTIFICATE_PEM)).toBe(true);
    expect(verifyInvoiceSignature(sha256Base64("tampered"), signed.signatureValue, TEST_CERTIFICATE_PEM)).toBe(false);
  });

  it("embeds a phase-2 QR with tags 1-9 for simplified invoices", () => {
    const qr = readQr(signed.qr);
    expect(qr[1]).toBe(seller.registrationName);
    expect(qr[2]).toBe("399999999900003");
    expect(qr[3]).toBe("2026-12-01T12:30:00"); // Riyadh time
    expect(qr[4]).toBe("447.35"); // (299 + 2*50 - 10) * 1.15
    expect(qr[5]).toBe("58.35");
    expect(qr[6]).toBe(signed.invoiceHash);
    expect(qr[7]).toBe(signed.signatureValue);
    expect(Buffer.isBuffer(qr[8])).toBe(true);
    expect(qr[9]).toBeDefined();
    expect(signed.xml).toContain(signed.qr);
  });

  it("escapes XML special characters", () => {
    expect(signed.xml).toContain("Training &amp; &lt;setup&gt;");
  });

  it("emits the KSA subtype and ICV/PIH references", () => {
    expect(signed.xml).toContain('<cbc:InvoiceTypeCode name="0200000">388</cbc:InvoiceTypeCode>');
    expect(signed.xml).toContain("<cbc:ID>ICV</cbc:ID><cbc:UUID>1</cbc:UUID>");
    expect(signed.xml).toContain(INITIAL_PIH);
  });

  it("omits tag 9 for standard invoices and includes buyer + delivery", () => {
    const std = signInvoice(
      base({
        profile: "standard",
        buyer: { registrationName: "Buyer Co", vatNumber: "300000000000003", address: { ...seller.address, buildingNumber: "5678" } },
      }),
      material,
    );
    expect(readQr(std.qr)[9]).toBeUndefined();
    expect(std.xml).toContain("<cbc:ActualDeliveryDate>2026-12-01</cbc:ActualDeliveryDate>");
    expect(std.xml).toContain('name="0100000"');
  });

  it("hash changes when any amount changes", () => {
    const other = computeInvoiceHash(base({ lines: [{ name: "x", quantity: 1, unitPrice: fromSar("1.00"), category: "S" }] }));
    expect(other).not.toBe(signed.invoiceHash);
  });
});

describe("chain", () => {
  it("advances ICV and PIH and refuses forks", () => {
    const link = nextLink(GENESIS);
    expect(link).toEqual({ icv: 1, previousInvoiceHash: INITIAL_PIH });
    const s1 = advance(GENESIS, 1, "h1");
    expect(nextLink(s1)).toEqual({ icv: 2, previousInvoiceHash: "h1" });
    expect(() => advance(s1, 3, "h3")).toThrow(/fork/);
  });
});

describe("QR phase 1", () => {
  it("builds the 5 mandatory tags", () => {
    const qr = readQr(buildQr({ sellerName: "A", vatNumber: "300000000000003", timestamp: "2026-01-01T00:00:00", totalWithVat: "115.00", vatTotal: "15.00" }));
    expect(Object.keys(qr)).toEqual(["1", "2", "3", "4", "5"]);
  });
});

describe("CSR config", () => {
  it("renders the environment template and rejects injection", () => {
    const input = {
      environment: "simulation" as const, commonName: "EGS1", egsSerial: "1-AutoComply|2-Web|3-001",
      organizationIdentifier: "399999999900003", organizationUnit: "Riyadh", organizationName: "Co", countryCode: "SA",
      invoiceType: "1100" as const, location: "Riyadh", industry: "Software",
    };
    expect(buildCsrConfig(input)).toContain("PREZATCA-Code-Signing");
    expect(() => buildCsrConfig({ ...input, commonName: "x\n[ evil ]" })).toThrow();
  });
});

describe("ZatcaClient", () => {
  const csid = { requestId: "1", binarySecurityToken: "TOKEN", secret: "SECRET" };
  it("reports simplified invoices with basic auth and parses warnings", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 202,
      json: async () => ({ reportingStatus: "REPORTED", validationResults: { warningMessages: [{ code: "W1", message: "warn", type: "WARNING", category: "x", status: "WARNING" }] } }),
    });
    const client = new ZatcaClient("sandbox", fetchMock);
    const res = await client.report(csid, { invoiceHash: "h", uuid: "u", xml: "<Invoice></Invoice>" });
    expect(res.status).toBe("REPORTED");
    expect(res.warnings).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe("https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/invoices/reporting/single");
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from("TOKEN:SECRET").toString("base64")}`);
    expect(JSON.parse(init.body).invoice).toBe(Buffer.from("<Invoice></Invoice>").toString("base64"));
  });
  it("throws on unexpected HTTP status", async () => {
    const client = new ZatcaClient("sandbox", vi.fn().mockResolvedValue({ status: 500, json: async () => ({}) }));
    await expect(client.clear(csid, { invoiceHash: "h", uuid: "u", xml: "x" })).rejects.toThrow(/500/);
  });
});

describe("ZatcaClient timeout", () => {
  it("aborts a hung gateway call", async () => {
    const hung = (_u: string, init: { signal?: AbortSignal }) =>
      new Promise<never>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    const client = new ZatcaClient("sandbox", hung, 20);
    await expect(client.report({ requestId: "1", binarySecurityToken: "x", secret: "y" }, { invoiceHash: "h", uuid: "u", xml: "<x/>" }))
      .rejects.toThrow(/timeout|aborted/i);
  });
});
