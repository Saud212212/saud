import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Password hashing with scrypt (memory-hard, built into Node). Format:
 *   scrypt$N$r$p$saltB64$hashB64
 * تجزئة كلمات المرور باستخدام scrypt.
 */
const PARAMS = { N: 2 ** 15, r: 8, p: 1, keylen: 64, maxmem: 128 * 2 ** 15 * 8 * 2 } as const;

function scryptAsync(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

/** Password policy: ≥ 12 chars, letters and digits. / سياسة كلمة المرور. */
export function checkPasswordPolicy(password: string): string[] {
  const issues: string[] = [];
  if (password.length < 12) issues.push("Password must be at least 12 characters");
  if (password.length > 256) issues.push("Password is too long");
  if (!/[A-Za-z؀-ۿ]/.test(password) || !/\d/.test(password)) issues.push("Password must contain letters and digits");
  return issues;
}

/** Hash a password. / تجزئة كلمة المرور. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password.normalize("NFKC"), salt, PARAMS.keylen, { N: PARAMS.N, r: PARAMS.r, p: PARAMS.p, maxmem: PARAMS.maxmem });
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

/** Constant-time password verification. / التحقق من كلمة المرور بزمن ثابت. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scryptAsync(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
