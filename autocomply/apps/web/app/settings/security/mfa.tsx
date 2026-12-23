"use client";

import { useActionState } from "react";
import { mfaDisableAction, mfaEnableAction, mfaSetupAction, type MfaState } from "../../actions";
import { Field } from "../../components";

const btn = "rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900 disabled:opacity-60";
const Err = ({ s }: { s: MfaState }) => (s.error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{s.error}</p> : null);

export function EnableMfa() {
  const [setup, setupAction, p1] = useActionState<MfaState, FormData>(mfaSetupAction, {});
  const [done, enableAction, p2] = useActionState<MfaState, FormData>(mfaEnableAction, {});

  if (done.step === "done" && done.recoveryCodes) {
    return (
      <div className="space-y-3">
        <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">تم تفعيل التحقق الثنائي. احفظ رموز الاسترداد في مكان آمن — لن تظهر مرة أخرى، وكل رمز يُستخدم مرة واحدة.</p>
        <ul dir="ltr" className="num grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-4 font-mono text-sm">{done.recoveryCodes.map((c) => <li key={c}>{c}</li>)}</ul>
      </div>
    );
  }
  if (setup.step === "scan" && setup.qrSvg) {
    return (
      <form action={enableAction} className="space-y-4">
        <p className="text-sm text-slate-600">امسح الرمز بتطبيق المصادقة (Google Authenticator أو Microsoft Authenticator)، ثم أدخل الرمز الظاهر.</p>
        {/* SVG generated server-side by the qrcode library from our own otpauth URI. */}
        <div className="w-[200px] rounded-lg border border-slate-200 bg-white" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
        <p className="text-xs text-slate-500">أو أدخل المفتاح يدوياً: <span dir="ltr" className="font-mono">{setup.secret}</span></p>
        <Field label="الرمز من التطبيق" name="code" pattern="[0-9]{6}" dir="ltr" />
        <Err s={done} />
        <button disabled={p2} className={btn}>{p2 ? "جارٍ التفعيل…" : "تفعيل"}</button>
      </form>
    );
  }
  return (
    <form action={setupAction} className="space-y-4">
      <Field label="كلمة المرور الحالية" name="password" type="password" dir="ltr" />
      <Err s={setup} />
      <button disabled={p1} className={btn}>{p1 ? "…" : "بدء التفعيل"}</button>
    </form>
  );
}

export function DisableMfa() {
  const [s, action, pending] = useActionState<MfaState, FormData>(mfaDisableAction, {});
  if (s.step === "disabled") return <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">تم إيقاف التحقق الثنائي.</p>;
  return (
    <form action={action} className="space-y-4">
      <Field label="كلمة المرور" name="password" type="password" dir="ltr" />
      <Field label="رمز التطبيق أو رمز استرداد" name="code" dir="ltr" />
      <Err s={s} />
      <button disabled={pending} className="rounded-lg border border-rose-300 px-4 py-2 font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60">إيقاف التحقق الثنائي</button>
    </form>
  );
}
