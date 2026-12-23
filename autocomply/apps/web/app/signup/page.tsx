import Link from "next/link";
import { SignupForm } from "./form";

export default function SignupPage() {
  return (
    <main className="mx-auto max-w-2xl p-6">
      <h1 className="mb-1 text-3xl font-bold text-brand-700">تسجيل منشأة جديدة</h1>
      <p className="mb-6 text-slate-500">تجربة مجانية 14 يوماً — بدون بطاقة ائتمانية.</p>
      <SignupForm />
      <p className="mt-6 text-center text-sm text-slate-500">
        لديك حساب؟ <Link href="/login" className="font-semibold text-brand-700 hover:underline">تسجيل الدخول</Link>
      </p>
    </main>
  );
}
