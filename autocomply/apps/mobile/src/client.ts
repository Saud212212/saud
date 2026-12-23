/**
 * API client for the mobile app. Tokens live in the device keychain (expo-secure-store); the
 * storage and fetch are injected so this file has no React Native dependency and is unit-tested.
 * عميل الواجهة البرمجية لتطبيق الجوال؛ الرموز محفوظة في سلسلة مفاتيح الجهاز.
 */
export interface TokenStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string) {
    super(`API ${status} ${code}`);
  }
}

export class SessionExpiredError extends Error {}

const ACCESS = "ac_at";
const REFRESH = "ac_rt";

interface Tokens { accessToken: string; refreshToken: string }

export class AutoComplyClient {
  private refreshing: Promise<boolean> | null = null;

  constructor(private readonly baseUrl: string, private readonly store: TokenStore, private readonly fetchImpl: FetchLike) {}

  async isSignedIn(): Promise<boolean> {
    return (await this.store.get(REFRESH)) !== null;
  }

  /**
   * Password step. Returns `{ mfaToken }` when the account has two-factor sign-in; call
   * `verifyMfa` with it. / الخطوة الأولى؛ تعيد رمزاً مؤقتاً إذا كان التحقق الثنائي مفعّلاً.
   */
  async login(email: string, password: string): Promise<{ mfaToken: string } | null> {
    const res = await this.fetchImpl(`${this.baseUrl}/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    const body = (await res.json().catch(() => null)) as (Partial<Tokens> & { error?: string; mfaRequired?: boolean; mfaToken?: string }) | null;
    if (res.status === 200 && body?.mfaRequired && body.mfaToken) return { mfaToken: body.mfaToken };
    if (res.status !== 200 || !body?.accessToken || !body.refreshToken) throw new ApiError(res.status, body?.error ?? "LOGIN_FAILED");
    await this.save({ accessToken: body.accessToken, refreshToken: body.refreshToken });
    return null;
  }

  /** Second step: a 6-digit code or a recovery code. / الخطوة الثانية: رمز من 6 أرقام أو رمز استرداد. */
  async verifyMfa(mfaToken: string, input: string): Promise<void> {
    const value = input.replace(/\s+/g, "");
    const payload = /^\d{6}$/.test(value) ? { mfaToken, code: value } : { mfaToken, recoveryCode: value };
    const res = await this.fetchImpl(`${this.baseUrl}/v1/auth/mfa/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const body = (await res.json().catch(() => null)) as (Partial<Tokens> & { error?: string }) | null;
    if (res.status !== 200 || !body?.accessToken || !body.refreshToken) throw new ApiError(res.status, body?.error ?? "MFA_FAILED");
    await this.save({ accessToken: body.accessToken, refreshToken: body.refreshToken });
  }

  async logout(): Promise<void> {
    const rt = await this.store.get(REFRESH);
    if (rt) await this.fetchImpl(`${this.baseUrl}/v1/auth/logout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: rt }) }).catch(() => undefined);
    await Promise.all([this.store.remove(ACCESS), this.store.remove(REFRESH)]);
  }

  /** Authenticated request; refreshes the access token once on 401 (single-flight). */
  async request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const send = async () => {
      const at = await this.store.get(ACCESS);
      return this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method ?? "GET",
        headers: { ...(at ? { authorization: `Bearer ${at}` } : {}), ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
    };
    let res = await send();
    if (res.status === 401) {
      if (!(await this.refresh())) throw new SessionExpiredError("Session expired");
      res = await send();
    }
    const data = (await res.json().catch(() => null)) as unknown;
    if (res.status >= 400) throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `HTTP_${res.status}`);
    return data as T;
  }

  private refresh(): Promise<boolean> {
    this.refreshing ??= (async () => {
      try {
        const rt = await this.store.get(REFRESH);
        if (!rt) return false;
        const res = await this.fetchImpl(`${this.baseUrl}/v1/auth/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: rt }) });
        const body = (await res.json().catch(() => null)) as Tokens | null;
        if (res.status !== 200 || !body?.accessToken) {
          await Promise.all([this.store.remove(ACCESS), this.store.remove(REFRESH)]);
          return false;
        }
        await this.save(body);
        return true;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  private async save(t: Tokens) {
    await Promise.all([this.store.set(ACCESS, t.accessToken), this.store.set(REFRESH, t.refreshToken)]);
  }
}

/** Amounts arrive as integer halalas. / المبالغ بالهللة. */
export const sar = (halalas: number) => `${(halalas / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ر.س`;
