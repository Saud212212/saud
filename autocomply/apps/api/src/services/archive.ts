import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/**
 * Write-once invoice archive. Production: S3 with Object Lock (retention set on the bucket, see
 * infra/terraform/storage.tf), so even an operator cannot delete or overwrite an invoice for 7 years.
 * أرشيف الفواتير غير القابل للتعديل: S3 مع قفل الكائنات في الإنتاج.
 */
export interface InvoiceArchive {
  readonly kind: string;
  put(key: string, body: string, contentType: string): Promise<void>;
}

export function archiveKey(i: { tenantId: string; number: string; uuid: string; issuedAt: Date }): string {
  const y = i.issuedAt.getUTCFullYear();
  const m = String(i.issuedAt.getUTCMonth() + 1).padStart(2, "0");
  const safe = i.number.replace(/[^A-Za-z0-9._-]/g, "_");
  return `invoices/${i.tenantId}/${y}/${m}/${safe}_${i.uuid}.xml`;
}

/** Local directory (development, on-premise without object storage). / مجلد محلي. */
export class DirectoryArchive implements InvoiceArchive {
  readonly kind = "directory";
  constructor(private readonly root: string) {}
  async put(key: string, body: string) {
    const path = resolve(join(this.root, key));
    if (!path.startsWith(resolve(this.root))) throw new Error("archive key escapes root");
    await mkdir(dirname(path), { recursive: true });
    // "wx": never overwrite an archived file. / لا يُستبدل ملف مؤرشف.
    await writeFile(path, body, { flag: "wx" }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "EEXIST") throw e;
    });
  }
}

/** S3 (Object Lock bucket). The SDK is loaded only when configured. / تخزين S3. */
export class S3Archive implements InvoiceArchive {
  readonly kind = "s3";
  private client?: Promise<{ send: (c: unknown) => Promise<unknown>; PutObjectCommand: typeof import("@aws-sdk/client-s3").PutObjectCommand }>;
  /**
   * @param endpoint S3-compatible store inside the customer's network (e.g. MinIO with Object Lock)
   *   for on-premise installs; path-style addressing. / مخزن متوافق مع S3 داخل شبكة العميل.
   */
  constructor(private readonly bucket: string, private readonly region: string, private readonly endpoint?: string) {}
  async put(key: string, body: string, contentType: string) {
    this.client ??= import("@aws-sdk/client-s3").then((m) => {
      const c = new m.S3Client({ region: this.region, ...(this.endpoint ? { endpoint: this.endpoint, forcePathStyle: true } : {}) });
      return { send: (cmd: unknown) => c.send(cmd as InstanceType<typeof m.PutObjectCommand>), PutObjectCommand: m.PutObjectCommand };
    });
    const { send, PutObjectCommand } = await this.client;
    const client = { send };
    // Object Lock buckets require an integrity checksum on every write. / مطلوب مع قفل الكائنات.
    await client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, ChecksumAlgorithm: "SHA256", IfNoneMatch: "*" }))
      .catch((e: { name?: string; $metadata?: { httpStatusCode?: number } }) => {
        if (e.$metadata?.httpStatusCode !== 412) throw e; // already archived
      });
  }
}
