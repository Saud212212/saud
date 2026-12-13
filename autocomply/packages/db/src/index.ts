import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/client.js";

export * from "../generated/client.js";

/**
 * Create a Prisma client. Use two clients in production:
 *  - `app` (role autocomply_app, subject to RLS) for all tenant-scoped requests;
 *  - `system` (owner role) only for signup/login/webhooks, which must look up rows before a
 *    tenant context exists.
 * إنشاء عميل قاعدة البيانات: عميل للتطبيق خاضع لسياسات RLS، وعميل نظام للمصادقة فقط.
 */
export function createPrismaClient(connectionString: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export type TenantTx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Run `fn` inside a transaction bound to `tenantId` (sets app.tenant_id for RLS).
 * تنفيذ العمليات داخل معاملة مرتبطة بمنشأة واحدة.
 */
export async function withTenant<T>(client: PrismaClient, tenantId: string, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
  if (!UUID.test(tenantId)) throw new Error("Invalid tenant id");
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return fn(tx);
  });
}
