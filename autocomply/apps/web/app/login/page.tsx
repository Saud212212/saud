import Link from "next/link";
import { LoginForm } from "./form";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h1 className="mb-1 text-3xl font-bold text-brand-700">AutoComply</h1>
        <p className="mb-8 text-slate-500">لا غرامات. لا تأخير. امتثال تلقائي.</p>
        <LoginForm />
        <p className="mt-6 text-center text-sm text-slate-500">
          ليس لديك حساب؟ <Link href="/signup" className="font-semibold text-brand-700 hover:underline">سجّل منشأتك</Link>
        </p>
      </div>
    </main>
  );
}
