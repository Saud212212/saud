/**
 * Role-based access control inside a tenant.
 * صلاحيات المستخدمين داخل المنشأة.
 */
export const ROLES = ["OWNER", "ADMIN", "ACCOUNTANT", "HR", "VIEWER"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "invoice:read", "invoice:write", "invoice:submit",
  "payment:read", "payment:write",
  "hr:read", "hr:write",
  "tax:read", "tax:write",
  "license:read", "license:write",
  "ai:use",
  "billing:manage", "members:manage", "settings:manage", "audit:read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = new Set<Permission>(PERMISSIONS);
const MATRIX: Record<Role, ReadonlySet<Permission>> = {
  OWNER: ALL,
  ADMIN: new Set(PERMISSIONS.filter((p) => p !== "billing:manage")),
  ACCOUNTANT: new Set<Permission>(["invoice:read", "invoice:write", "invoice:submit", "payment:read", "payment:write", "audit:read", "tax:read", "tax:write", "license:read", "ai:use"]),
  HR: new Set<Permission>(["hr:read", "hr:write", "invoice:read", "license:read", "license:write", "ai:use"]),
  VIEWER: new Set<Permission>(["invoice:read", "payment:read", "hr:read", "tax:read", "license:read", "ai:use"]),
};

/** Does role have permission? / هل يملك الدور هذه الصلاحية؟ */
export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role].has(permission);
}

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}
