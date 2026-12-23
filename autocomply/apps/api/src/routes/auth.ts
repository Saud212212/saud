import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import {
  checkPasswordPolicy, generateRecoveryCodes, generateTotpSecret, hashPassword, hashRecoveryCode, InvalidTokenError, issueAccessToken,
  issueMfaToken, otpauthUri, PLAN_IDS, verifyMfaToken, verifyPassword, verifyTotp, type Role,
} from "@autocomply/auth";
import { isValidVatNumber } from "@autocomply/compliance-core";
import { INITIAL_PIH } from "@autocomply/zatca";
import { decryptSecret, encryptSecret, hashToken, newRefreshToken } from "../crypto.js";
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
    if (user.mfa?.enabledAt) {
      // Password ok, second factor still required: no session yet. / مطلوب الرمز الثنائي.
      return { mfaRequired: true, mfaToken: await issueMfaToken(user.id, m.tenantId, ctx.jwtSecret) };
    }
    await ctx.store.appendAudit(m.tenantId, { actorUserId: user.id, action: "auth.login", entity: "user", entityId: user.id, ip: req.ip });
    return { ...(await issue(user.id, m.tenantId, m.role, req.headers["user-agent"] ?? null, req.ip)), tenants: memberships };
  });

  /**
   * Second login step: a TOTP code or a one-time recovery code.
   * الخطوة الثانية للدخول: رمز تطبيق المصادقة أو رمز استرداد لمرة واحدة.
   */
  app.post("/mfa/verify", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z.object({
      mfaToken: z.string().min(20).max(2000),
      code: z.string().regex(/^\d{6}$/).optional(),
      recoveryCode: z.string().min(8).max(20).optional(),
    }).refine((b) => Boolean(b.code) !== Boolean(b.recoveryCode), "Provide exactly one of code or recoveryCode").parse(req.body);
    let claims: { userId: string; tenantId: string };
    try {
      claims = await verifyMfaToken(body.mfaToken, ctx.jwtSecret);
    } catch (e) {
      if (e instanceof InvalidTokenError) return reply.status(401).send({ error: "MFA_TOKEN_INVALID" });
      throw e;
    }
    const user = await ctx.store.getUser(claims.userId);
    const role = await ctx.store.getMembershipRole(claims.tenantId, claims.userId);
    if (!user?.mfa?.enabledAt || !user.mfa.secretEnc || !role) return reply.status(401).send({ error: "MFA_TOKEN_INVALID" });
    const ok = body.code
      ? await checkTotp(user.id, user.mfa.secretEnc, user.mfa.lastStep, body.code)
      : await ctx.store.consumeRecoveryCode(user.id, hashRecoveryCode(body.recoveryCode ?? ""));
    if (!ok) {
      await ctx.store.appendAudit(claims.tenantId, { actorUserId: user.id, action: "auth.mfa_failed", entity: "user", entityId: user.id, ip: req.ip });
      return reply.status(401).send({ error: "MFA_CODE_INVALID" });
    }
    await ctx.store.appendAudit(claims.tenantId, {
      actorUserId: user.id, action: body.code ? "auth.login" : "auth.login_recovery_code", entity: "user", entityId: user.id, ip: req.ip,
      metadata: { mfa: true },
    });
    return issue(user.id, claims.tenantId, role, req.headers["user-agent"] ?? null, req.ip);
  });

  const checkTotp = async (userId: string, secretEnc: string, lastStep: number | null, code: string) => {
    const step = verifyTotp(decryptSecret(secretEnc, ctx.secretsKey), code, ctx.now(), lastStep);
    return step !== null && (await ctx.store.claimTotpStep(userId, step));
  };
  const authed = ctx.requires("invoice:read"); // any member may manage their own second factor

  app.get("/mfa", { preHandler: authed }, async (req) => {
    const u = await ctx.store.getUser(req.auth!.userId);
    return { enabled: Boolean(u?.mfa?.enabledAt), recoveryCodesLeft: u?.mfa?.enabledAt ? u.mfa.recoveryCodesLeft : 0 };
  });

  /** Enrolment step 1 (password re-check): new secret + otpauth URI. / بدء التفعيل. */
  app.post("/mfa/setup", { preHandler: authed, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { password } = z.object({ password: z.string().max(256) }).parse(req.body);
    const u = await ctx.store.getUser(req.auth!.userId);
    if (!u || !(await verifyPassword(password, u.passwordHash))) return reply.status(401).send({ error: "INVALID_CREDENTIALS" });
    if (u.mfa?.enabledAt) return reply.status(409).send({ error: "MFA_ALREADY_ENABLED" });
    const secret = generateTotpSecret();
    await ctx.store.setTotpSecret(u.id, encryptSecret(secret, ctx.secretsKey));
    return { secret, otpauthUri: otpauthUri(secret, u.email, ctx.brandName ?? "AutoComply.sa") };
  });

  /** Enrolment step 2: confirm a code, receive recovery codes once. / تأكيد التفعيل واستلام رموز الاسترداد. */
  app.post("/mfa/enable", { preHandler: authed, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const a = req.auth!;
    const u = await ctx.store.getUser(a.userId);
    if (!u?.mfa?.secretEnc) return reply.status(409).send({ error: "MFA_SETUP_REQUIRED" });
    if (u.mfa.enabledAt) return reply.status(409).send({ error: "MFA_ALREADY_ENABLED" });
    if (!(await checkTotp(u.id, u.mfa.secretEnc, u.mfa.lastStep, code))) return reply.status(400).send({ error: "MFA_CODE_INVALID" });
    const recoveryCodes = generateRecoveryCodes();
    await ctx.store.enableTotp(u.id, recoveryCodes.map(hashRecoveryCode), ctx.now());
    await ctx.store.appendAudit(a.tenantId, { actorUserId: u.id, action: "auth.mfa_enabled", entity: "user", entityId: u.id, ip: req.ip });
    return { enabled: true, recoveryCodes };
  });

  /** Turn 2FA off: needs the password AND a current code (or a recovery code). / إيقاف التحقق الثنائي. */
  app.post("/mfa/disable", { preHandler: authed, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = z.object({ password: z.string().max(256), code: z.string().regex(/^\d{6}$/).optional(), recoveryCode: z.string().min(8).max(20).optional() }).parse(req.body);
    const a = req.auth!;
    const u = await ctx.store.getUser(a.userId);
    if (!u?.mfa?.enabledAt || !u.mfa.secretEnc) return reply.status(409).send({ error: "MFA_NOT_ENABLED" });
    if (!(await verifyPassword(body.password, u.passwordHash))) return reply.status(401).send({ error: "INVALID_CREDENTIALS" });
    const ok = body.code
      ? await checkTotp(u.id, u.mfa.secretEnc, u.mfa.lastStep, body.code)
      : body.recoveryCode ? await ctx.store.consumeRecoveryCode(u.id, hashRecoveryCode(body.recoveryCode)) : false;
    if (!ok) return reply.status(400).send({ error: "MFA_CODE_INVALID" });
    await ctx.store.disableTotp(u.id);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: u.id, action: "auth.mfa_disabled", entity: "user", entityId: u.id, ip: req.ip });
    return { enabled: false };
  });

  /** Replace all recovery codes (needs a current code). / إعادة توليد رموز الاسترداد. */
  app.post("/mfa/recovery-codes", { preHandler: authed, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    const a = req.auth!;
    const u = await ctx.store.getUser(a.userId);
    if (!u?.mfa?.enabledAt || !u.mfa.secretEnc) return reply.status(409).send({ error: "MFA_NOT_ENABLED" });
    if (!(await checkTotp(u.id, u.mfa.secretEnc, u.mfa.lastStep, code))) return reply.status(400).send({ error: "MFA_CODE_INVALID" });
    const recoveryCodes = generateRecoveryCodes();
    await ctx.store.enableTotp(u.id, recoveryCodes.map(hashRecoveryCode), u.mfa.enabledAt);
    await ctx.store.appendAudit(a.tenantId, { actorUserId: u.id, action: "auth.mfa_recovery_regenerated", entity: "user", entityId: u.id, ip: req.ip });
    return { recoveryCodes };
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
    return { user: user && { id: user.id, email: user.email, fullName: user.fullName, mfaEnabled: Boolean(user.mfa?.enabledAt) }, role: a.role, tenant, subscription };
  });
};
