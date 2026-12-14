import { execFile } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { buildCsrConfig, type Csid, type CsrInput } from "@autocomply/zatca";
import { encryptSecret } from "../crypto.js";
import type { EgsEnvironment, EgsRecord, Store } from "../store/types.js";

const run = promisify(execFile);

/**
 * EGS onboarding (ZATCA Fatoora): generate secp256k1 key + CSR, exchange CSR + OTP for a
 * compliance CSID. Production CSID activation follows after the compliance sample checks.
 * تسجيل وحدة إصدار الفواتير لدى الهيئة: توليد المفتاح وطلب الشهادة وتبادله مع رمز OTP.
 */
export interface CsrGenerator {
  generate(cfg: string): Promise<{ privateKeyPem: string; csrPem: string }>;
}

/** Uses the openssl binary via execFile (no shell, no injection). / يستخدم OpenSSL بدون صدفة. */
export class OpenSslCsrGenerator implements CsrGenerator {
  async generate(cfg: string) {
    const dir = await mkdtemp(join(tmpdir(), "egs-"));
    try {
      const { privateKey } = generateKeyPairSync("ec", { namedCurve: "secp256k1" });
      const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
      await writeFile(join(dir, "key.pem"), privateKeyPem, { mode: 0o600 });
      await writeFile(join(dir, "csr.cnf"), cfg, { mode: 0o600 });
      await run("openssl", ["req", "-new", "-sha256", "-key", join(dir, "key.pem"), "-config", join(dir, "csr.cnf"), "-out", join(dir, "egs.csr")]);
      return { privateKeyPem, csrPem: await readFile(join(dir, "egs.csr"), "utf8") };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

export interface CsidIssuer {
  requestComplianceCsid(env: EgsEnvironment, csrPem: string, otp: string): Promise<Csid>;
}

export class EgsOnboardingService {
  constructor(
    private readonly store: Store,
    private readonly csr: CsrGenerator,
    private readonly issuer: CsidIssuer,
    private readonly secretsKey: string,
    /** Persists the compliance request id needed later for the production CSID. */
    private readonly onComplianceCsid?: (tenantId: string, egsId: string, requestId: string) => Promise<void>,
  ) {}

  async onboard(tenantId: string, req: { environment: EgsEnvironment; otp: string; branchName: string; industry: string; city: string; invoiceTypes: CsrInput["invoiceType"] }): Promise<EgsRecord> {
    const tenant = await this.store.getTenant(tenantId);
    if (!tenant) throw new Error("NOT_FOUND");
    const cfg = buildCsrConfig({
      environment: req.environment,
      commonName: `AutoComply-${tenant.vatNumber}`,
      egsSerial: `1-AutoComply|2-Cloud|3-${tenantId}`,
      organizationIdentifier: tenant.vatNumber,
      organizationUnit: req.branchName,
      organizationName: tenant.legalNameAr,
      countryCode: "SA",
      invoiceType: req.invoiceTypes,
      location: req.city,
      industry: req.industry,
    });
    const { privateKeyPem, csrPem } = await this.csr.generate(cfg);
    const csid = await this.issuer.requestComplianceCsid(req.environment, csrPem, req.otp);
    const egs = await this.store.upsertEgs(tenantId, {
      name: req.branchName,
      environment: req.environment,
      status: "COMPLIANCE",
      certificate: Buffer.from(csid.binarySecurityToken, "base64").toString("utf8"),
      privateKeyEnc: encryptSecret(privateKeyPem, this.secretsKey),
      csidSecretEnc: encryptSecret(csid.secret, this.secretsKey),
    });
    if (this.onComplianceCsid && csid.requestId) await this.onComplianceCsid(tenantId, egs.id, csid.requestId);
    return egs;
  }
}
