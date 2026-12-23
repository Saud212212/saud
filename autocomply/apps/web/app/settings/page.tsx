import { api } from "@/lib/api";
import { msg } from "@/lib/messages";
import type { Settings } from "@/lib/types";
import { Card, Field, Select, Submit } from "../components";
import { tryApi } from "@/lib/api";
import { date } from "@/lib/format";
import { activateEgsAction, onboardEgsAction, revokeApiKeyAction, saveSettingsAction } from "../module-actions";
import { Flash, Locked, Shell, Table } from "../shell";
import { NewApiKey } from "./api-keys";

const EGS_AR: Record<string, string> = { PENDING_ONBOARDING: "بانتظار التسجيل", COMPLIANCE: "مرحلة الامتثال", ACTIVE: "مفعّلة للإنتاج", REVOKED: "ملغاة" };
const th = (v: number | { a: number; b: number } | undefined) => (typeof v === "number" ? String(v) : "");

/** Settings and ZATCA onboarding. / الإعدادات والربط مع الهيئة. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const [s, egs, keys] = await Promise.all([
    api<Settings>("/v1/settings", { returnTo: "/settings" }), api<{ status: string; environment: string; name: string } | null>("/v1/egs", { returnTo: "/settings" }),
    tryApi<{ items: { id: string; name: string; prefix: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }[] }>("/v1/api-keys", "/settings"),
  ]);
  return (
    <Shell active="/settings" title="الإعدادات" actions={<span className="flex gap-2"><a href="/settings/developers" className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100">توثيق الـ API</a><a href="/settings/integrations" className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100">ربط سلة وزد</a><a href="/settings/security" className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100">أمان الحساب والتحقق الثنائي</a></span>}>
      <Flash {...msg(sp)} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="الربط مع منصة فاتورة (ZATCA)">
          <p className="mb-4 text-sm">الحالة: <span className="font-semibold">{egs ? `${EGS_AR[egs.status] ?? egs.status} · ${egs.environment}` : "غير مسجلة"}</span></p>
          <ol className="mb-4 list-decimal space-y-1 ps-5 text-sm text-slate-600">
            <li>احصل على رمز OTP من بوابة فاتورة (fatoora.zatca.gov.sa).</li>
            <li>سجّل الوحدة هنا لتحصل على شهادة الامتثال.</li>
            <li>اضغط «تفعيل الإنتاج» لإرسال نماذج فحص الامتثال واستلام شهادة الإنتاج.</li>
          </ol>
          <form action={onboardEgsAction} className="grid gap-3 sm:grid-cols-2">
            <Select label="البيئة" name="environment" options={[["simulation", "المحاكاة"], ["production", "الإنتاج"], ["sandbox", "بيئة المطورين"]]} />
            <Field label="رمز OTP" name="otp" pattern="[0-9]{6}" dir="ltr" />
            <Field label="اسم الفرع" name="branchName" defaultValue="Main Branch" />
            <Field label="النشاط" name="industry" defaultValue="Trading" />
            <Field label="المدينة" name="city" defaultValue="Riyadh" />
            <Select label="أنواع الفواتير" name="invoiceTypes" options={[["1100", "ضريبية ومبسطة"], ["1000", "ضريبية فقط"], ["0100", "مبسطة فقط"]]} />
            <div className="sm:col-span-2"><Submit>تسجيل الوحدة</Submit></div>
          </form>
          {egs?.status === "COMPLIANCE" && (
            <form action={activateEgsAction} className="mt-4 border-t border-slate-200 pt-4">
              <input type="hidden" name="invoiceTypes" value="1100" />
              <Submit tone="secondary">تفعيل الإنتاج (فحص الامتثال)</Submit>
            </form>
          )}
        </Card>

        <Card title="إعدادات الامتثال">
          <form action={saveSettingsAction} className="grid gap-3 sm:grid-cols-2">
            <Select label="دورية إقرار القيمة المضافة" name="vatFrequency" defaultValue={s.vatFrequency} options={[["QUARTERLY", "ربع سنوي"], ["MONTHLY", "شهري (أكثر من 40 مليون)"]]} />
            <Select label="سنة الزكاة" name="zakatCalendar" defaultValue={s.zakatCalendar} options={[["GREGORIAN", "ميلادية"], ["HIJRI", "هجرية"]]} />
            <Field label="يوم استحقاق الرواتب في الشهر التالي" name="salaryDueDay" type="number" min="1" max="28" defaultValue={String(s.salaryDueDay)} />
            <Field label="رقم المنشأة في وزارة الموارد البشرية" name="molEstablishmentId" dir="ltr" required={false} defaultValue={s.molEstablishmentId ?? ""} />
            <Field label="الرصيد البنكي الحالي (ريال)" name="bankOpeningBalance" type="number" step="0.01" dir="ltr" defaultValue={(s.bankOpeningBalance / 100).toFixed(2)} />
            <Field label="رابط إرسال التنبيهات اليومية (https)" name="alertWebhookUrl" type="url" dir="ltr" required={false} defaultValue={s.alertWebhookUrl ?? ""} />
            <fieldset className="sm:col-span-2 rounded-lg border border-slate-200 p-3">
              <legend className="px-1 text-sm font-medium">حدود نطاقات (من منصة قوى) — الحد الأدنى للنسبة ٪</legend>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="أخضر منخفض" name="nt_LOW_GREEN" type="number" step="0.01" min="0" max="100" required={false} defaultValue={th(s.nitaqatThresholds?.LOW_GREEN)} />
                <Field label="أخضر متوسط" name="nt_MID_GREEN" type="number" step="0.01" min="0" max="100" required={false} defaultValue={th(s.nitaqatThresholds?.MID_GREEN)} />
                <Field label="أخضر مرتفع" name="nt_HIGH_GREEN" type="number" step="0.01" min="0" max="100" required={false} defaultValue={th(s.nitaqatThresholds?.HIGH_GREEN)} />
                <Field label="بلاتيني" name="nt_PLATINUM" type="number" step="0.01" min="0" max="100" required={false} defaultValue={th(s.nitaqatThresholds?.PLATINUM)} />
              </div>
              <Field label="النشاط الاقتصادي في نطاقات" name="nitaqatActivity" required={false} defaultValue={s.nitaqatActivity ?? ""} />
            </fieldset>
            <div className="sm:col-span-2"><Submit>حفظ الإعدادات</Submit></div>
          </form>
        </Card>
      </div>
      <Card title="مفاتيح الربط مع نقاط البيع والمتاجر وأنظمة ERP" className="mt-6">
        {!keys.ok ? <Locked code={keys.code} /> : (<>
          <p className="mb-3 text-sm text-slate-600">يستخدم النظام الخارجي المفتاح لإصدار الفواتير عبر <code dir="ltr">POST /v1/invoices</code> بترويسة <code dir="ltr">Authorization: Bearer ak_live_…</code>. المفتاح مقصور على مسارات الفواتير.</p>
          <Table head={["الاسم", "المفتاح", "آخر استخدام", "الحالة", ""]} empty={keys.data.items.length === 0}>
            {keys.data.items.map((k) => (
              <tr key={k.id}>
                <td>{k.name}</td><td className="num">{k.prefix}…</td><td>{k.lastUsedAt ? date(k.lastUsedAt) : "—"}</td>
                <td>{k.revokedAt ? <span className="text-rose-700">ملغى</span> : "فعّال"}</td>
                <td>{!k.revokedAt && <form action={revokeApiKeyAction}><input type="hidden" name="id" value={k.id} /><button className="text-xs text-rose-700 hover:underline">إلغاء</button></form>}</td>
              </tr>
            ))}
          </Table>
          <NewApiKey />
        </>)}
      </Card>
    </Shell>
  );
}
