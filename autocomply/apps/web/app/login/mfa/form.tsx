"use client";

import { useActionState } from "react";
import { mfaVerifyAction, type FormState } from "../../actions";
import { Field } from "../../components";

export function MfaForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(mfaVerifyAction, {});
  return (
    <form action={action} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <Field label="الرمز" name="code" dir="ltr" placeholder="123456" />
      {state.error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white hover:bg-brand-900 disabled:opacity-60">
        {pending ? "جارٍ التحقق…" : "تحقق"}
      </button>
    </form>
  );
}
