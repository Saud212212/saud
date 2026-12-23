import { MfaForm } from "./form";

/** Second login step (TOTP or recovery code). / خطوة التحقق الثنائي. */
export default function MfaPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h1 className="mb-1 text-2xl font-bold text-brand-700">التحقق الثنائي</h1>
        <p className="mb-8 text-slate-500">أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة، أو أحد رموز الاسترداد.</p>
        <MfaForm />
      </div>
    </main>
  );
}
