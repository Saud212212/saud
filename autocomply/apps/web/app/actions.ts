"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { api, ApiError, publicPost } from "@/lib/api";
import { clearSession, setSession } from "@/lib/session";

/**
 * Server Functions for auth and invoice creation. Validation happens here AND in the API.
 * دوال الخادم للمصادقة وإنشاء الفواتير — التحقق هنا وفي الواجهة الخلفية.
 */
export interface FormState { error?: string }

type Tokens = { accessToken: string; refreshToken: string; expiresIn: number };

const ERRORS_AR: Record<string, string> = {
  INVALID_CREDENTIALS: "البريد الإلكتروني أو كلمة المرور غير صحيحة",
  MFA_CODE_INVALID: "الرمز غير صحيح أو مستخدم مسبقاً",
  MFA_TOKEN_INVALID: "انتهت مهلة خطوة التحقق، سجّل الدخول من جديد",
  MFA_ALREADY_ENABLED: "التحقق الثنائي مفعّل مسبقاً",
  MFA_NOT_ENABLED: "التحقق الثنائي غير مفعّل",
  MFA_SETUP_REQUIRED: "ابدأ الإعداد من جديد",
  ALREADY_REGISTERED: "هذه المنشأة أو البريد الإلكتروني مسجّل مسبقاً",
  WEAK_PASSWORD: "كلمة المرور ضعيفة: 12 حرفاً على الأقل وتحتوي حروفاً وأرقاماً",
  VALIDATION: "يرجى مراجعة الحقول المدخلة",
  EGS_NOT_ONBOARDED: "يجب ربط وحدة الفوترة بمنصة فاتورة قبل إصدار الفواتير",
  INVOICE_INVALID: "بيانات الفاتورة لا تطابق قواعد الهيئة",
  ENTITLEMENT_INVOICE_QUOTA: "تم بلوغ الحد الشهري للفواتير في خطتك",
  ENTITLEMENT_INACTIVE: "الاشتراك منتهٍ — يرجى التجديد",
};

function toMessage(e: unknown): string {
  if (e instanceof ApiError) {
    const code = (e.body as { error?: string } | null)?.error ?? "";
    if (e.status === 429) return "محاولات كثيرة، حاول بعد دقيقة";
    return ERRORS_AR[code] ?? "تعذّر إتمام الطلب، حاول مرة أخرى";
  }
  return "تعذّر الاتصال بالخادم";
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

const MFA_COOKIE = "ac_mfa";

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  let needsMfa = false;
  try {
    const res = await publicPost<Tokens | { mfaRequired: true; mfaToken: string }>("/v1/auth/login", { email: str(form, "email"), password: String(form.get("password") ?? "") });
    if ("mfaRequired" in res) {
      // Short-lived, httpOnly: the browser never reads it. / رمز مؤقت في ملف تعريف ارتباط محمي.
      (await cookies()).set(MFA_COOKIE, res.mfaToken, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/login", maxAge: 300 });
      needsMfa = true;
    } else {
      await setSession(res);
    }
  } catch (e) {
    return { error: toMessage(e) };
  }
  redirect(needsMfa ? "/login/mfa" : "/");
}

/** Second login step. / الخطوة الثانية لتسجيل الدخول. */
export async function mfaVerifyAction(_: FormState, form: FormData): Promise<FormState> {
  const jar = await cookies();
  const mfaToken = jar.get(MFA_COOKIE)?.value;
  if (!mfaToken) return { error: ERRORS_AR.MFA_TOKEN_INVALID ?? "انتهت مهلة خطوة التحقق" };
  const code = str(form, "code").replace(/\s/g, "");
  const body = /^\d{6}$/.test(code) ? { mfaToken, code } : { mfaToken, recoveryCode: code };
  try {
    await setSession(await publicPost<Tokens>("/v1/auth/mfa/verify", body));
  } catch (e) {
    return { error: toMessage(e) };
  }
  jar.delete({ name: MFA_COOKIE, path: "/login" });
  redirect("/");
}

export interface MfaState extends FormState { step?: "scan" | "done" | "disabled"; secret?: string; qrSvg?: string; recoveryCodes?: string[] }

/** Enrolment: password → secret + QR. / بدء تفعيل التحقق الثنائي. */
export async function mfaSetupAction(_: MfaState, form: FormData): Promise<MfaState> {
  try {
    const r = await api<{ secret: string; otpauthUri: string }>("/v1/auth/mfa/setup", { method: "POST", body: { password: String(form.get("password") ?? "") }, returnTo: "/settings/security" });
    const QRCode = await import("qrcode");
    const qrSvg = await QRCode.toString(r.otpauthUri, { type: "svg", margin: 1, width: 200 });
    return { step: "scan", secret: r.secret, qrSvg };
  } catch (e) {
    return { error: toMessage(e) };
  }
}

export async function mfaEnableAction(prev: MfaState, form: FormData): Promise<MfaState> {
  try {
    const r = await api<{ recoveryCodes: string[] }>("/v1/auth/mfa/enable", { method: "POST", body: { code: str(form, "code") }, returnTo: "/settings/security" });
    return { step: "done", recoveryCodes: r.recoveryCodes };
  } catch (e) {
    return { ...prev, error: toMessage(e) };
  }
}

export async function mfaDisableAction(_: MfaState, form: FormData): Promise<MfaState> {
  const code = str(form, "code").replace(/\s/g, "");
  try {
    await api("/v1/auth/mfa/disable", {
      method: "POST", returnTo: "/settings/security",
      body: { password: String(form.get("password") ?? ""), ...(/^\d{6}$/.test(code) ? { code } : { recoveryCode: code }) },
    });
    return { step: "disabled" };
  } catch (e) {
    return { error: toMessage(e) };
  }
}

export async function signupAction(_: FormState, form: FormData): Promise<FormState> {
  try {
    await setSession(await publicPost<Tokens>("/v1/auth/signup", {
      email: str(form, "email"), password: String(form.get("password") ?? ""), fullName: str(form, "fullName"), plan: str(form, "plan") || "BASIC",
      company: {
        legalNameAr: str(form, "legalNameAr"), vatNumber: str(form, "vatNumber"), ...(str(form, "crNumber") ? { crNumber: str(form, "crNumber") } : {}),
        street: str(form, "street"), buildingNumber: str(form, "buildingNumber"), citySubdivision: str(form, "citySubdivision"), city: str(form, "city"), postalZone: str(form, "postalZone"),
      },
    }));
  } catch (e) {
    return { error: toMessage(e) };
  }
  redirect("/");
}

export async function logoutAction() {
  await clearSession();
  redirect("/login");
}

const lineSchema = z.object({ name: z.string().min(1), quantity: z.coerce.number().positive(), unitPrice: z.string().regex(/^\d+(\.\d{1,2})?$/) });

export async function createInvoiceAction(_: FormState, form: FormData): Promise<FormState> {
  const names = form.getAll("name").map(String);
  const quantities = form.getAll("quantity").map(String);
  const prices = form.getAll("unitPrice").map(String);
  const lines = names.map((name, i) => ({ name: name.trim(), quantity: quantities[i], unitPrice: prices[i] })).filter((l) => l.name);
  const parsed = z.array(lineSchema).min(1).safeParse(lines);
  if (!parsed.success) return { error: "أدخل بنداً واحداً على الأقل بسعر صحيح (منزلتان عشريتان كحد أقصى)" };
  const profile = str(form, "profile") === "standard" ? "standard" : "simplified";
  const buyerName = str(form, "buyerName");
  try {
    await api("/v1/invoices", {
      method: "POST",
      returnTo: "/invoices/new",
      body: {
        profile,
        lines: parsed.data.map((l) => ({ ...l, category: "S" })),
        ...(buyerName ? {
          buyer: {
            registrationName: buyerName,
            ...(str(form, "buyerVat") ? { vatNumber: str(form, "buyerVat") } : {}),
            ...(profile === "standard" ? { address: { street: str(form, "buyerStreet"), buildingNumber: str(form, "buyerBuilding"), citySubdivision: str(form, "buyerDistrict"), city: str(form, "buyerCity"), postalZone: str(form, "buyerPostal"), countryCode: "SA" } } : {}),
          },
        } : {}),
      },
    });
  } catch (e) {
    return { error: toMessage(e) };
  }
  redirect("/?issued=1");
}
