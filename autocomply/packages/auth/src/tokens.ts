import { SignJWT, jwtVerify, errors } from "jose";
import { isRole, type Role } from "./rbac.js";

/**
 * Short-lived access tokens (HS256 JWT) carrying user, tenant and role. Refresh tokens are
 * opaque random values stored hashed in the database (see api sessions).
 * رموز الوصول قصيرة العمر تحمل المستخدم والمنشأة والدور.
 */
export interface AccessClaims {
  readonly userId: string;
  readonly tenantId: string;
  readonly role: Role;
}

const ISSUER = "autocomply";
const AUDIENCE = "autocomply-api";

function keyFrom(secret: string): Uint8Array {
  if (secret.length < 32) throw new Error("JWT secret must be at least 32 characters");
  return new TextEncoder().encode(secret);
}

/** Issue an access token. / إصدار رمز وصول. */
export async function issueAccessToken(claims: AccessClaims, secret: string, ttlSeconds = 900): Promise<string> {
  return new SignJWT({ tid: claims.tenantId, role: claims.role })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(keyFrom(secret));
}

export class InvalidTokenError extends Error {
  constructor(reason: string) {
    super(`Invalid token: ${reason}`);
    this.name = "InvalidTokenError";
  }
}

/** Verify an access token; throws InvalidTokenError. / التحقق من رمز الوصول. */
export async function verifyAccessToken(token: string, secret: string): Promise<AccessClaims> {
  try {
    const { payload } = await jwtVerify(token, keyFrom(secret), { issuer: ISSUER, audience: AUDIENCE, algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.tid !== "string" || !isRole(payload.role)) {
      throw new InvalidTokenError("missing claims");
    }
    return { userId: payload.sub, tenantId: payload.tid, role: payload.role };
  } catch (e) {
    if (e instanceof InvalidTokenError) throw e;
    if (e instanceof errors.JWTExpired) throw new InvalidTokenError("expired");
    throw new InvalidTokenError("verification failed");
  }
}

const MFA_AUDIENCE = "autocomply-mfa";

/**
 * Short-lived (5 min) token proving the password step passed; only accepted by the MFA verify
 * endpoint (separate audience, so it can never be used as an access token).
 * رمز مؤقت يثبت اجتياز كلمة المرور، صالح فقط لخطوة التحقق الثنائي.
 */
export async function issueMfaToken(userId: string, tenantId: string, secret: string, ttlSeconds = 300): Promise<string> {
  return new SignJWT({ tid: tenantId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId).setIssuer(ISSUER).setAudience(MFA_AUDIENCE).setIssuedAt().setExpirationTime(`${ttlSeconds}s`)
    .sign(keyFrom(secret));
}

export async function verifyMfaToken(token: string, secret: string): Promise<{ userId: string; tenantId: string }> {
  try {
    const { payload } = await jwtVerify(token, keyFrom(secret), { issuer: ISSUER, audience: MFA_AUDIENCE, algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || typeof payload.tid !== "string") throw new InvalidTokenError("missing claims");
    return { userId: payload.sub, tenantId: payload.tid };
  } catch (e) {
    if (e instanceof InvalidTokenError) throw e;
    throw new InvalidTokenError(e instanceof errors.JWTExpired ? "expired" : "verification failed");
  }
}
