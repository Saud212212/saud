import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { can, verifyAccessToken, InvalidTokenError, type AccessClaims, type Permission } from "@autocomply/auth";
import type { PaymentProvider } from "@autocomply/payments";
import { InvoiceValidationError } from "@autocomply/zatca";
import { authRoutes } from "./routes/auth.js";
import { billingRoutes } from "./routes/billing.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { egsRoutes } from "./routes/egs.js";
import { invoiceRoutes } from "./routes/invoices.js";
import { toolRoutes } from "./routes/tools.js";
import { DomainError, InvoicingService } from "./services/invoicing.js";
import type { EgsOnboardingService } from "./services/egs-onboarding.js";
import type { ZatcaSubmitter } from "./services/zatca-submitter.js";
import type { Store } from "./store/types.js";

/**
 * Fastify application factory (all dependencies injected → testable without network).
 * مصنع التطبيق: كل الاعتماديات تُحقن لتسهيل الاختبار.
 */
export interface AppDeps {
  store: Store;
  payments: PaymentProvider;
  submitter: ZatcaSubmitter;
  onboarding?: EgsOnboardingService;
  jwtSecret: string;
  secretsKey: string;
  corsOrigins: string[];
  publicAppUrl: string;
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

  app.addHook("onRequest", async (req) => {
    const h = req.headers.authorization;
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
    if (err instanceof DomainError) return reply.status(err.httpStatus).send({ error: err.code, message: err.message });
    const status = typeof (err as { statusCode?: unknown }).statusCode === "number" ? (err as { statusCode: number }).statusCode : 500;
    if (status >= 500) req.log.error({ err }, "unhandled error");
    return reply.status(status).send({ error: status >= 500 ? "INTERNAL" : "BAD_REQUEST", message: status >= 500 ? "Internal error" : (err as Error).message });
  });

  const requires = (p: Permission) => async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.auth) return reply.status(401).send({ error: "UNAUTHENTICATED" });
    if (!can(req.auth.role, p)) return reply.status(403).send({ error: "FORBIDDEN" });
  };

  const ctx: AppContext = { ...deps, now, requires, invoicing: new InvoicingService(deps.store, deps.submitter, deps.secretsKey, now) };

  app.get("/health", async () => ({ ok: true }));
  await app.register(authRoutes(ctx), { prefix: "/v1/auth" });
  await app.register(invoiceRoutes(ctx), { prefix: "/v1/invoices" });
  await app.register(billingRoutes(ctx), { prefix: "/v1" });
  await app.register(dashboardRoutes(ctx), { prefix: "/v1/dashboard" });
  await app.register(egsRoutes(ctx), { prefix: "/v1/egs" });
  await app.register(toolRoutes(ctx), { prefix: "/v1/tools" });
  return app;
}

/** Client IP for audit logs. / عنوان العميل لسجل التدقيق. */
export const ipOf = (req: FastifyRequest): string => req.ip;
