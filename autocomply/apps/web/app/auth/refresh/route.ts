import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { API_URL } from "@/lib/api";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "@/lib/session";

/**
 * Rotates the refresh token and returns to `next` (same-origin paths only: no open redirect).
 * تجديد الجلسة ثم العودة إلى الصفحة المطلوبة (مسارات داخلية فقط).
 */
export async function GET(req: NextRequest) {
  const next = req.nextUrl.searchParams.get("next") ?? "/";
  const safeNext = next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
  const jar = await cookies();
  const rt = jar.get(REFRESH_COOKIE)?.value;
  const toLogin = () => {
    const r = NextResponse.redirect(new URL("/login", req.url));
    r.cookies.delete(ACCESS_COOKIE);
    r.cookies.delete(REFRESH_COOKIE);
    return r;
  };
  if (!rt) return toLogin();
  const res = await fetch(`${API_URL}/v1/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: rt }), cache: "no-store" });
  if (!res.ok) return toLogin();
  const t = (await res.json()) as { accessToken: string; refreshToken: string; expiresIn: number };
  const out = NextResponse.redirect(new URL(safeNext, req.url));
  const base = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };
  out.cookies.set(ACCESS_COOKIE, t.accessToken, { ...base, maxAge: t.expiresIn - 30 });
  out.cookies.set(REFRESH_COOKIE, t.refreshToken, { ...base, maxAge: 30 * 86_400 });
  return out;
}
