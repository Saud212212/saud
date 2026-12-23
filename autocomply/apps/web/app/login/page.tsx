import Link from "next/link";
import { readBrand } from "@/lib/brand";
import { BrandMark } from "../brand-mark";
import { LoginForm } from "./form";

export default function LoginPage() {
  const b = readBrand();
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md">
        <h1 className="mb-1"><BrandMark size="lg" /></h1>
        <p className="mb-8 text-slate-500">{b.tagline}</p>
        <LoginForm />
        <p className="mt-6 text-center text-sm text-slate-500">
          ليس لديك حساب؟ <Link href="/signup" className="font-semibold text-brand-700 hover:underline">سجّل منشأتك</Link>
        </p>
      </div>
    </main>
  );
}
