import Link from "next/link";
import { InvoiceForm } from "./form";

export default function NewInvoicePage() {
  return (
    <main className="mx-auto max-w-3xl p-6">
      <Link href="/" className="text-sm text-brand-700 hover:underline">← العودة للوحة التحكم</Link>
      <h1 className="mb-6 mt-2 text-2xl font-bold">فاتورة إلكترونية جديدة</h1>
      <InvoiceForm />
    </main>
  );
}
