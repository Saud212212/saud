"use server";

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

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  try {
    await setSession(await publicPost<Tokens>("/v1/auth/login", { email: str(form, "email"), password: String(form.get("password") ?? "") }));
  } catch (e) {
    return { error: toMessage(e) };
  }
  redirect("/");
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
