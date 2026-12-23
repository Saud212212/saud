"use client";

import { useActionState } from "react";
import { signupAction, type FormState } from "../actions";
import { Card, Field } from "../components";

export function SignupForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(signupAction, {});
  return (
    <form action={action} className="space-y-5">
      <Card title="بيانات المسؤول">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الاسم الكامل" name="fullName" />
          <Field label="البريد الإلكتروني" name="email" type="email" dir="ltr" />
          <Field label="كلمة المرور (12 حرفاً على الأقل)" name="password" type="password" dir="ltr" />
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">الخطة</span>
            <select name="plan" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="BASIC">أساسي — 299 ر.س/شهر</option>
              <option value="PROFESSIONAL">محترف — 999 ر.س/شهر</option>
              <option value="ENTERPRISE">مؤسسي — 4,999 ر.س/شهر</option>
            </select>
          </label>
        </div>
      </Card>
      <Card title="بيانات المنشأة (كما في شهادة التسجيل الضريبي)">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الاسم القانوني" name="legalNameAr" />
          <Field label="الرقم الضريبي (15 رقماً)" name="vatNumber" pattern="3[0-9]{13}3" dir="ltr" placeholder="3XXXXXXXXXXXXX3" />
          <Field label="السجل التجاري (اختياري)" name="crNumber" required={false} pattern="[0-9]{10}" dir="ltr" />
          <Field label="الشارع" name="street" />
          <Field label="رقم المبنى (4 أرقام)" name="buildingNumber" pattern="[0-9]{4}" dir="ltr" />
          <Field label="الحي" name="citySubdivision" />
          <Field label="المدينة" name="city" />
          <Field label="الرمز البريدي (5 أرقام)" name="postalZone" pattern="[0-9]{5}" dir="ltr" />
        </div>
      </Card>
      {state.error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-lg bg-brand-700 px-4 py-3 font-semibold text-white hover:bg-brand-900 disabled:opacity-60">
        {pending ? "جارٍ الإنشاء…" : "إنشاء الحساب"}
      </button>
    </form>
  );
}
