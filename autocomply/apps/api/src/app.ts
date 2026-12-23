import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { can, checkEntitlement, verifyAccessToken, InvalidTokenError, type AccessClaims, type Feature, type Permission } from "@autocomply/auth";
import type { ChatModel, OcrEngine } from "@autocomply/ai";
import type { PaymentProvider } from "@autocomply/payments";
import { InvoiceValidationError, ZatcaApiError } from "@autocomply/zatca";
import { authRoutes } from "./routes/auth.js";
import { billingRoutes } from "./routes/billing.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { egsRoutes } from "./routes/egs.js";
import { invoiceRoutes } from "./routes/invoices.js";
import { toolRoutes } from "./routes/tools.js";
import { aiRoutes } from "./routes/ai.js";
import { API_KEY_PREFIX, apiKeyRoutes, hashApiKey } from "./routes/api-keys.js";
import { storeRoutes } from "./routes/stores.js";
import { addonRoutes, opsRoutes } from "./routes/addons.js";
import { buildOpenApi } from "./openapi.js";
import { bankingRoutes } from "./routes/banking.js";
import { complianceRoutes } from "./routes/compliance.js";
import { hrRoutes } from "./routes/hr.js";
import { licenseRoutes } from "./routes/licenses.js";
import { settingsRoutes } from "./routes/settings.js";
import { taxRoutes } from "./routes/tax.js";
import type { ActivationService } from "./services/activation.js";
import { NotConfiguredOpenBanking, StatementParseError, type OpenBankingProvider } from "./services/banking.js";
import { InsightsService } from "./services/insights.js";
import { DomainError, InvoicingService } from "./services/invoicing.js";
import type { ModulesStore } from "./store/modules-types.js";
import type { EgsOnboardingService } from "./services/egs-onboarding.js";
import type { ZatcaSubmitter } from "./services/zatca-submitter.js";
import type { Store } from "./store/types.js";

/**
 * Fastify application factory (all dependencies injected → testable without network).
 * مصنع التطبيق: كل الاعتماديات تُحقن لتسهيل الاختبار.
 */
export interface AppDeps {
  store: Store;
  modules: ModulesStore;
  /** Production activation (compliance samples + production CSID). / تفعيل الإنتاج. */
  activation?: ActivationService;
  openBanking?: OpenBankingProvider;
  ocr?: OcrEngine;
  /** null = assistant answers from the knowledge base only. / بدون نموذج: الإجابة من قاعدة المعرفة. */
  chatModel?: ChatModel | null;
  /** Gateway for new checkouts. / بوابة الدفع للدفعات الجديدة. */
  payments: PaymentProvider;
  /** Other configured gateways: they still receive webhooks. / بوابات أخرى تستقبل الويب هوك. */
  extraPaymentProviders?: PaymentProvider[];
  submitter: ZatcaSubmitter;
  onboarding?: EgsOnboardingService;
  jwtSecret: string;
  secretsKey: string;
  corsOrigins: string[];
  publicAppUrl: string;
  /** Public base URL of this API (shown in webhook URLs). / العنوان العام للواجهة البرمجية. */
  publicApiUrl?: string;
  /** Product name shown to customers (white-label deployments). Default "AutoComply". / اسم المنتج. */
  brandName?: string;
  /** Bearer token for the operations team endpoints (/v1/ops); unset disables them. / رمز فريق التشغيل. */
  opsApiToken?: string;
  clock?: () => Date;
  logger?: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AccessClaims | null;
    rawBody?: string;
  }
}

export interface AppContext extends AppDeps {
  invoicing: InvoicingService;
  insights: InsightsService;
  openBanking: OpenBankingProvider;
  /** preHandler: the tenant's plan must include the feature. / الخطة يجب أن تشمل الميزة. */
  entitled: (f: Feature) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  now: () => Date;
  /** preHandler that requires a valid token and the permission. / يتطلب رمزاً صالحاً وصلاحية. */
  requires: (p: Permission) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ? { redact: ["req.headers.authorization", "req.headers.cookie"] } : false,
    bodyLimit: 1_048_576,
    trustProxy: true,
  });
  const now = deps.clock ?? (() => new Date());

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: deps.corsOrigins, credentials: true });
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  app.decorateRequest("auth", null);
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    const raw = typeof body === "string" ? body : body.toString("utf8");
    req.rawBody = raw;
    try {
      done(null, raw.length ? JSON.parse(raw) : {});
    } catch {
      done(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }), undefined);
    }
  });

  // HyperPay posts its encrypted webhook as hex in text/plain. / ويب هوك هايبر باي نص عادي.
  app.addContentTypeParser("text/plain", { parseAs: "string", bodyLimit: 256 * 1024 }, (req, body, done) => {
    req.rawBody = typeof body === "string" ? body : body.toString("utf8");
    done(null, req.rawBody);
  });

  app.addHook("onRequest", async (req, reply) => {
    const h = req.headers.authorization;
    if (h?.startsWith(`Bearer ${API_KEY_PREFIX}`)) {
      // Integration key: invoice endpoints only, Enterprise plan only. / مفتاح ربط: الفواتير فقط.
      const key = await deps.modules.findApiKey(hashApiKey(h.slice(7)));
      if (!key || key.revokedAt) return reply.status(401).send({ error: "INVALID_API_KEY" });
      const path = req.url.split("?")[0] ?? "";
      if (!(path === "/v1/invoices" || path.startsWith("/v1/invoices/"))) return reply.status(403).send({ error: "API_KEY_SCOPE" });
      const sub = await deps.store.getSubscription(key.tenantId);
      const ent = sub ? checkEntitlement(sub, now(), { feature: "api_access" }) : { ok: false as const, reason: "inactive" as const };
      if (!ent.ok) return reply.status(402).send({ error: `ENTITLEMENT_${ent.reason.toUpperCase()}`, feature: "api_access" });
      await deps.modules.touchApiKey(key.id, now());
      // ACCOUNTANT-level role; actor id is the key id (a UUID, recorded in the audit log).
      req.auth = { userId: key.id, tenantId: key.tenantId, role: "ACCOUNTANT" };
      return;
    }
    if (h?.startsWith("Bearer ")) {
      try {
        req.auth = await verifyAccessToken(h.slice(7), deps.jwtSecret);
      } catch (e) {
        if (!(e instanceof InvalidTokenError)) throw e;
        req.auth = null;
      }
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) return reply.status(400).send({ error: "VALIDATION", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    if (err instanceof InvoiceValidationError) return reply.status(422).send({ error: "INVOICE_INVALID", issues: err.issues });
    // Upstream Fatoora failure (bad/expired OTP, gateway down): logged, not echoed. / خطأ من منصة فاتورة.
    if (err instanceof ZatcaApiError) {
      req.log.warn({ zatcaStatus: err.httpStatus, body: err.body }, "zatca api error");
      return reply.status(502).send({ error: "ZATCA_API_ERROR", zatcaStatus: err.httpStatus });
    }
    if (err instanceof DomainError) return reply.status(err.httpStatus).send({ error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) });
    if (err instanceof StatementParseError) return reply.status(422).send({ error: "STATEMENT_INVALID", message: err.message });
    const status = typeof (err as { statusCode?: unknown }).statusCode === "number" ? (err as { statusCode: number }).statusCode : 500;
    if (status >= 500) req.log.error({ err }, "unhandled error");
    return reply.status(status).send({ error: status >= 500 ? "INTERNAL" : "BAD_REQUEST", message: status >= 500 ? "Internal error" : (err as Error).message });
  });

  const requires = (p: Permission) => async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.auth) return reply.status(401).send({ error: "UNAUTHENTICATED" });
    if (!can(req.auth.role, p)) return reply.status(403).send({ error: "FORBIDDEN" });
  };

  const entitled = (f: Feature) => async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.auth) return reply.status(401).send({ error: "UNAUTHENTICATED" });
    const sub = await deps.store.getSubscription(req.auth.tenantId);
    const r = sub ? checkEntitlement(sub, now(), { feature: f }) : { ok: false as const, reason: "inactive" as const };
    if (!r.ok) return reply.status(402).send({ error: `ENTITLEMENT_${r.reason.toUpperCase()}`, feature: f });
  };

  const ctx: AppContext = {
    ...deps, now, requires, entitled, openBanking: deps.openBanking ?? new NotConfiguredOpenBanking(),
    invoicing: new InvoicingService(deps.store, deps.submitter, deps.secretsKey, now),
    insights: new InsightsService(deps.store, deps.modules),
  };

  app.get("/health", async () => ({ ok: true }));
  /** Public OpenAPI description of the integration API. / وصف واجهة الربط. */
  app.get("/v1/openapi.json", async () => buildOpenApi(deps.publicApiUrl ?? "http://localhost:4000", deps.brandName));
  await app.register(authRoutes(ctx), { prefix: "/v1/auth" });
  await app.register(invoiceRoutes(ctx), { prefix: "/v1/invoices" });
  await app.register(billingRoutes(ctx), { prefix: "/v1" });
  await app.register(dashboardRoutes(ctx), { prefix: "/v1/dashboard" });
  await app.register(egsRoutes(ctx), { prefix: "/v1/egs" });
  await app.register(toolRoutes(ctx), { prefix: "/v1/tools" });
  await app.register(settingsRoutes(ctx), { prefix: "/v1/settings" });
  await app.register(hrRoutes(ctx), { prefix: "/v1/hr" });
  await app.register(taxRoutes(ctx), { prefix: "/v1/tax" });
  await app.register(licenseRoutes(ctx), { prefix: "/v1/licenses" });
  await app.register(bankingRoutes(ctx), { prefix: "/v1/banking" });
  await app.register(aiRoutes(ctx), { prefix: "/v1/ai" });
  await app.register(complianceRoutes(ctx), { prefix: "/v1/compliance" });
  await app.register(apiKeyRoutes(ctx), { prefix: "/v1/api-keys" });
  await app.register(storeRoutes(ctx), { prefix: "/v1/integrations/stores" });
  await app.register(addonRoutes(ctx), { prefix: "/v1/addons" });
  await app.register(opsRoutes(ctx), { prefix: "/v1/ops" });
  return app;
}

/** Client IP for audit logs. / عنوان العميل لسجل التدقيق. */
export const ipOf = (req: FastifyRequest): string => req.ip;
