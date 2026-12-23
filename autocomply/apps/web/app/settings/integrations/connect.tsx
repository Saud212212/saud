"use client";

import { useActionState, useState } from "react";
import { ERROR_AR } from "@/lib/messages";
import { connectStoreAction, type StoreState } from "../../module-actions";

/** Connect a Salla or Zid store. / ربط متجر سلة أو زد. */
export function ConnectStore() {
  const [state, action, pending] = useActionState<StoreState, FormData>(connectStoreAction, {});
  const [platform, setPlatform] = useState("salla");
  const input = "w-full rounded-lg border border-slate-300 px-3 py-2";
  if (state.webhookUrl) {
    return (
      <div className="space-y-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-medium">{state.platform === "zid" ? "تم الربط. سجّل الويب هوك في زد بهذه البيانات (لن تظهر كلمة المرور مرة أخرى):" : "تم الربط. أضف هذا الرابط في إعدادات الويب هوك في سلة لأحداث الطلبات:"}</p>
        <code dir="ltr" className="block break-all rounded bg-white p-2 text-xs">{state.webhookUrl}</code>
        {state.username && <code dir="ltr" className="block break-all rounded bg-white p-2 text-xs">username: {state.username} · password: {state.password}</code>}
        <a href="/settings/integrations" className="inline-block pt-1 font-semibold text-brand-700 hover:underline">تم — عرض المتاجر المربوطة</a>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">المنصة
          <select name="platform" value={platform} onChange={(e) => setPlatform(e.target.value)} className={`mt-1 ${input}`}>
            <option value="salla">سلة</option><option value="zid">زد</option>
          </select>
        </label>
        <label className="text-sm">اسم المتجر<input name="name" required maxLength={80} className={`mt-1 ${input}`} /></label>
        <label className="text-sm">{platform === "salla" ? "رقم التاجر في سلة (اختياري)" : "رقم المتجر في زد (اختياري)"}
          <input name="externalStoreId" dir="ltr" pattern="[0-9]{1,20}" className={`mt-1 ${input}`} />
        </label>
        {platform === "salla" && (
          <label className="text-sm">مفتاح توقيع الويب هوك من لوحة شركاء سلة
            <input name="secret" dir="ltr" required minLength={16} className={`mt-1 ${input}`} />
          </label>
        )}
      </div>
      {state.error && <p role="alert" className="text-sm text-rose-700">{ERROR_AR[state.error] ?? "تعذّر ربط المتجر"}</p>}
      <button disabled={pending} className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900 disabled:opacity-60">ربط المتجر</button>
    </form>
  );
}
