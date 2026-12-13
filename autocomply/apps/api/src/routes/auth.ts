import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { checkPasswordPolicy, hashPassword, issueAccessToken, PLAN_IDS, verifyPassword, type Role } from "@autocomply/auth";
import { isValidVatNumber } from "@autocomply/compliance-core";
import { INITIAL_PIH } from "@autocomply/zatca";
import { hashToken, newRefreshToken } from "../crypto.js";
import type { AppContext } from "../app.js";

const REFRESH_TTL_MS = 30 * 86_400_000;
const TRIAL_DAYS = 14;
// Pre-computed hash so login timing does not reveal whether an email exists.
const DUMMY_HASH = "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + Buffer.alloc(64).toString("base64");

const signupSchema = z.object({
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  password: z.string().max(256),
  fullName: z.string().trim().min(2).max(120),
  plan: z.enum(PLAN_IDS).default("BASIC"),
  company: z.object({
    legalNameAr: z.string().trim().min(2).max(200),
    vatNumber: z.string().refine(isValidVatNumber, "Invalid VAT number (15 digits, starts and ends with 3)"),
    crNumber: z.string().regex(/^\d{10}$/).optional(),
    street: z.string().trim().min(1).max(200),
    buildingNumber: z.string().regex(/^\d{4}$/),
    citySubdivision: z.string().trim().min(1).max(100),
    city: z.string().trim().min(1).max(100),
    postalZone: z.string().regex(/^\d{5}$/),
  }),
});

const loginSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().max(256),
  tenantId: z.uuid().optional(),
});

/**
 * Signup / login / refresh (rotating, reuse-detecting) / logout / me.
 * التسجيل والدخول وتجديد الجلسة (مع كشف إعادة الاستخدام) والخروج.
 */
export const authRoutes = (ctx: AppContext): FastifyPluginAsync => async (app) => {
  const issue = async (userId: string, tenantId: string, role: Role, ua: string | null, ip: string) => {
    const accessToken = await issueAccessToken({ userId, tenantId, role }, ctx.jwtSecret);
    const refresh = newRefreshToken();
    await ctx.store.createSession({ userId, tenantId, tokenHash: refresh.hash, expiresAt: new Date(ctx.now().getTime() + REFRESH_TTL_MS), userAgent: ua, ip });
    return { accessToken, refreshToken: refresh.token, tokenType: "Bearer", expiresIn: 900, tenantId, role };
  };

  app.post("/signup", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = signupSchema.parse(req.body);
    const policy = checkPasswordPolicy(body.password);
    if (policy.length) return reply.status(400).send({ error: "WEAK_PASSWORD", issues: policy });
    const { street, buildingNumber, citySubdivision, city, postalZone, legalNameAr, vatNumber, crNumber } = body.company;
    try {
      const { tenantId, userId } = await ctx.store.createTenantWithOwner({
        tenant: { legalNameAr, vatNumber, crNumber: crNumber ?? null, address: { street, buildingNumber, citySubdivision, city, postalZone } },
        user: { email: body.email, passwordHash: await hashPassword(body.password), fullName: body.fullName },
        subscription: { planId: body.plan, status: "TRIALING", currentPeriodEnd: new Date(ctx.now().getTime() + TRIAL_DAYS * 86_400_000) },
        initialInvoiceHash: INITIAL_PIH,
      });
      await ctx.store.appendAudit(tenantId, { actorUserId: userId, action: "tenant.signup", entity: "tenant", entityId: tenantId, ip: req.ip });
      return reply.status(201).send(await issue(userId, tenantId, "OWNER", req.headers["user-agent"] ?? null, req.ip));
    } catch (e) {
      // Same response for duplicate email or VAT number: no account enumeration.
      if (e instanceof Error && e.message.startsWith("UNIQUE:")) return reply.status(409).send({ error: "ALREADY_REGISTERED" });
      throw e;
    }
  });

  app.post("/login", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const user = await ctx.store.findUserByEmail(body.email);
    const ok = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) return reply.status(401).send({ error: "INVALID_CREDENTIALS" });
    const memberships = await ctx.store.listMemberships(user.id);
    const m = body.tenantId ? memberships.find((x) => x.tenantId === body.tenantId) : memberships[0];
    if (!m) return reply.status(403).send({ error: "NO_TENANT_ACCESS" });
    await ctx.store.appendAudit(m.tenantId, { actorUserId: user.id, action: "auth.login", entity: "user", entityId: user.id, ip: req.ip });
    return { ...(await issue(user.id, m.tenantId, m.role, req.headers["user-agent"] ?? null, req.ip)), tenants: memberships };
  });

  app.post("/refresh", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { refreshToken } = z.object({ refreshToken: z.string().min(20).max(200) }).parse(req.body);
    const h = hashToken(refreshToken);
    const s = await ctx.store.findSession(h);
    if (!s) return reply.status(401).send({ error: "INVALID_REFRESH" });
    if (s.revokedAt) {
      // Reuse of a rotated token => likely theft: kill every session of the user.
      await ctx.store.revokeAllSessions(s.userId);
      await ctx.store.appendAudit(s.tenantId, { actorUserId: s.userId, action: "auth.refresh_reuse", entity: "user", entityId: s.userId, ip: req.ip });
      return reply.status(401).send({ error: "INVALID_REFRESH" });
    }
    if (s.expiresAt < ctx.now()) return reply.status(401).send({ error: "INVALID_REFRESH" });
    const role = await ctx.store.getMembershipRole(s.tenantId, s.userId);
    if (!role) return reply.status(403).send({ error: "NO_TENANT_ACCESS" });
    await ctx.store.revokeSession(h);
    return issue(s.userId, s.tenantId, role, req.headers["user-agent"] ?? null, req.ip);
  });

  app.post("/logout", async (req, reply) => {
    const { refreshToken } = z.object({ refreshToken: z.string().max(200) }).parse(req.body);
    await ctx.store.revokeSession(hashToken(refreshToken));
    return reply.status(204).send();
  });

  app.get("/me", { preHandler: ctx.requires("invoice:read") }, async (req) => {
    const a = req.auth!;
    const [user, tenant, subscription] = await Promise.all([ctx.store.getUser(a.userId), ctx.store.getTenant(a.tenantId), ctx.store.getSubscription(a.tenantId)]);
    return { user: user && { id: user.id, email: user.email, fullName: user.fullName }, role: a.role, tenant, subscription };
  });
};
