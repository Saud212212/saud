import { DirectoryArchive, S3Archive, type InvoiceArchive } from "./services/archive.js";
import { HyperPayProvider, MoyasarProvider, TapProvider, type PaymentProvider } from "@autocomply/payments";
import { z } from "zod";

/**
 * Environment configuration, validated at boot (fail fast on misconfiguration).
 * إعدادات البيئة مع التحقق منها عند الإقلاع.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  /** Owner-role connection: auth + webhooks only. */
  DATABASE_URL_SYSTEM: z.string().url(),
  /** autocomply_app role connection (RLS enforced): all tenant-scoped requests. */
  DATABASE_URL_APP: z.string().url(),
  JWT_SECRET: z.string().min(32),
  /** 32-byte base64 key for AES-256-GCM encryption of EGS private keys (use KMS in production). */
  SECRETS_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "SECRETS_KEY must be 32 bytes base64"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  /** Public base URL of this API (gateways POST webhooks here). / العنوان العام للواجهة البرمجية. */
  PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
  /** Gateway used for new checkouts. Every configured gateway still receives webhooks. / بوابة الدفع الافتراضية. */
  PAYMENT_PROVIDER: z.enum(["moyasar", "tap", "hyperpay"]).default("moyasar"),
  MOYASAR_SECRET_KEY: z.string().min(1).optional(),
  MOYASAR_WEBHOOK_SECRET: z.string().min(16).optional(),
  TAP_SECRET_KEY: z.string().min(1).optional(),
  HYPERPAY_ACCESS_TOKEN: z.string().min(1).optional(),
  HYPERPAY_ENTITY_ID: z.string().min(1).optional(),
  HYPERPAY_BRANDS: z.string().default("VISA MASTER APPLEPAY"),
  HYPERPAY_WEBHOOK_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
  HYPERPAY_MODE: z.enum(["test", "live"]).default("test"),
  /** Optional: OpenAI-compatible LLM for the assistant (GPT-4o by default). Without it, answers come from the knowledge base. */
  LLM_API_KEY: z.string().min(1).optional(),
  LLM_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  LLM_MODEL: z.string().min(1).default("gpt-4o"),
  /** Operations team token for /v1/ops (consulting and course scheduling). / رمز فريق التشغيل. */
  OPS_API_TOKEN: z.string().min(32).optional(),
  /** Invoice archive: S3 bucket with Object Lock (production) or a local directory. / أرشيف الفواتير. */
  ARCHIVE_BUCKET: z.string().min(3).optional(),
  ARCHIVE_REGION: z.string().min(3).optional(),
  ARCHIVE_DIR: z.string().min(1).optional(),
  /** Redis for the background worker (ZATCA retries, daily alerts). */
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  /** Local Tesseract binary for purchase-invoice OCR; empty disables OCR. */
  TESSERACT_BIN: z.string().default("tesseract"),
  /** Dev only: accept invoices locally without calling ZATCA. Refused in production. */
  ZATCA_OFFLINE: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
}).refine((c) => !(c.NODE_ENV === "production" && c.ZATCA_OFFLINE), { message: "ZATCA_OFFLINE is not allowed in production", path: ["ZATCA_OFFLINE"] })
  .refine((c) => c.PAYMENT_PROVIDER !== "moyasar" || (c.MOYASAR_SECRET_KEY && c.MOYASAR_WEBHOOK_SECRET), { message: "Moyasar keys missing", path: ["MOYASAR_SECRET_KEY"] })
  .refine((c) => c.PAYMENT_PROVIDER !== "tap" || c.TAP_SECRET_KEY, { message: "Tap key missing", path: ["TAP_SECRET_KEY"] })
  .refine((c) => c.PAYMENT_PROVIDER !== "hyperpay" || (c.HYPERPAY_ACCESS_TOKEN && c.HYPERPAY_ENTITY_ID && c.HYPERPAY_WEBHOOK_KEY), { message: "HyperPay settings missing", path: ["HYPERPAY_ACCESS_TOKEN"] })
  .refine((c) => !c.ARCHIVE_BUCKET || c.ARCHIVE_REGION, { message: "ARCHIVE_REGION is required with ARCHIVE_BUCKET", path: ["ARCHIVE_REGION"] })
  // Production must keep a write-once copy. / الإنتاج يتطلب أرشيفاً غير قابل للتعديل.
  .refine((c) => c.NODE_ENV !== "production" || c.ARCHIVE_BUCKET || c.ARCHIVE_DIR, { message: "Set ARCHIVE_BUCKET (or ARCHIVE_DIR on-premise) in production", path: ["ARCHIVE_BUCKET"] });

/**
 * Every gateway whose keys are set; the first is the one used for new checkouts.
 * كل بوابات الدفع المضبوطة، والأولى هي المستخدمة للدفع الجديد.
 */
export function paymentProviders(c: Config): PaymentProvider[] {
  const all: PaymentProvider[] = [];
  if (c.MOYASAR_SECRET_KEY && c.MOYASAR_WEBHOOK_SECRET) all.push(new MoyasarProvider(c.MOYASAR_SECRET_KEY, c.MOYASAR_WEBHOOK_SECRET));
  if (c.TAP_SECRET_KEY) all.push(new TapProvider(c.TAP_SECRET_KEY, `${c.PUBLIC_API_URL}/v1/webhooks/payments/tap`));
  if (c.HYPERPAY_ACCESS_TOKEN && c.HYPERPAY_ENTITY_ID && c.HYPERPAY_WEBHOOK_KEY) {
    all.push(new HyperPayProvider({
      accessToken: c.HYPERPAY_ACCESS_TOKEN, entityId: c.HYPERPAY_ENTITY_ID, brands: c.HYPERPAY_BRANDS, webhookKeyHex: c.HYPERPAY_WEBHOOK_KEY,
      mode: c.HYPERPAY_MODE, widgetPageUrl: `${c.PUBLIC_APP_URL}/pay/hyperpay`,
    }));
  }
  return [...all.filter((p) => p.name === c.PAYMENT_PROVIDER), ...all.filter((p) => p.name !== c.PAYMENT_PROVIDER)];
}

export type Config = z.infer<typeof schema>;

/** The configured archive, if any. / الأرشيف المضبوط. */
export function invoiceArchive(c: Config): InvoiceArchive | undefined {
  if (c.ARCHIVE_BUCKET && c.ARCHIVE_REGION) return new S3Archive(c.ARCHIVE_BUCKET, c.ARCHIVE_REGION);
  if (c.ARCHIVE_DIR) return new DirectoryArchive(c.ARCHIVE_DIR);
  return undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // An empty value (KEY= in a .env file) means "not set". / القيمة الفارغة تعني غير مضبوط.
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== "")));
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid configuration: ${fields}`);
  }
  return parsed.data;
}
