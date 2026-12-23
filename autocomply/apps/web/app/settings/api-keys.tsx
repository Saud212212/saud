"use client";

import { useActionState } from "react";
import { ERROR_AR } from "@/lib/messages";
import { createApiKeyAction, type KeyState } from "../module-actions";

/** Create an integration key; it is shown once. / إنشاء مفتاح ربط يُعرض مرة واحدة. */
export function NewApiKey() {
  const [state, action, pending] = useActionState<KeyState, FormData>(createApiKeyAction, {});
  return (
    <form action={action} className="mt-4 space-y-3">
      <div className="flex gap-2">
        <input name="name" required maxLength={80} placeholder="اسم النظام (مثل: نقطة البيع - الفرع الرئيسي)" className="flex-1 rounded-lg border border-slate-300 px-3 py-2" />
        <button disabled={pending} className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900 disabled:opacity-60">إنشاء مفتاح</button>
      </div>
      {state.error && <p role="alert" className="text-sm text-rose-700">{ERROR_AR[state.error] ?? "تعذّر إنشاء المفتاح"}</p>}
      {state.key && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <p className="mb-2 font-medium">انسخ المفتاح الآن؛ لن يُعرض مرة أخرى:</p>
          <code dir="ltr" className="block break-all rounded bg-white p-2 text-xs">{state.key}</code>
        </div>
      )}
    </form>
  );
}
