import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "./session";

export const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly body: unknown) {
    super(`API ${status}`);
  }
}

/** Unauthenticated call (login/signup/refresh). / استدعاء بدون مصادقة. */
export async function publicPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/**
 * Authenticated server-side call. If the access token expired, bounce through the refresh
 * route handler (cookies can only be written there, not while rendering).
 * استدعاء موثّق من الخادم مع تجديد الرمز عند انتهائه.
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown; returnTo?: string } = {}): Promise<T> {
  const jar = await cookies();
  const at = jar.get(ACCESS_COOKIE)?.value;
  const returnTo = init.returnTo ?? "/";
  if (!at) redirect(jar.has(REFRESH_COOKIE) ? `/auth/refresh?next=${encodeURIComponent(returnTo)}` : "/login");
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${at}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    cache: "no-store",
  });
  if (res.status === 401) redirect(`/auth/refresh?next=${encodeURIComponent(returnTo)}`);
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}
