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
  MOYASAR_SECRET_KEY: z.string().min(1),
  MOYASAR_WEBHOOK_SECRET: z.string().min(16),
  /** Optional: OpenAI-compatible LLM for the assistant (GPT-4o by default). Without it, answers come from the knowledge base. */
  LLM_API_KEY: z.string().min(1).optional(),
  LLM_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  LLM_MODEL: z.string().min(1).default("gpt-4o"),
  /** Redis for the background worker (ZATCA retries, daily alerts). */
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  /** Local Tesseract binary for purchase-invoice OCR; empty disables OCR. */
  TESSERACT_BIN: z.string().default("tesseract"),
  /** Dev only: accept invoices locally without calling ZATCA. Refused in production. */
  ZATCA_OFFLINE: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
}).refine((c) => !(c.NODE_ENV === "production" && c.ZATCA_OFFLINE), { message: "ZATCA_OFFLINE is not allowed in production", path: ["ZATCA_OFFLINE"] });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid configuration: ${fields}`);
  }
  return parsed.data;
}
