import "server-only";
import { cookies } from "next/headers";

/**
 * Tokens live only in httpOnly cookies (BFF pattern): browser JS never sees them.
 * الرموز في ملفات تعريف ارتباط httpOnly فقط ولا يصل إليها جافاسكربت المتصفح.
 */
export const ACCESS_COOKIE = "ac_at";
export const REFRESH_COOKIE = "ac_rt";

const base = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };

export async function setSession(t: { accessToken: string; refreshToken: string; expiresIn: number }) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, t.accessToken, { ...base, maxAge: t.expiresIn - 30 });
  jar.set(REFRESH_COOKIE, t.refreshToken, { ...base, maxAge: 30 * 86_400 });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}
