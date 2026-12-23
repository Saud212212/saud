import Script from "next/script";

/**
 * Hosts HyperPay's COPYandPAY widget (an iframe from oppwa.com: card data never touches our
 * servers). Every query parameter is validated; the return URL must be on our own origin.
 * صفحة الدفع عبر هايبر باي: بيانات البطاقة داخل إطار هايبر باي فقط.
 */
export default async function HyperPayPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const appOrigin = new URL(process.env.PUBLIC_APP_URL ?? "http://localhost:3000").origin;
  const checkoutId = sp.checkoutId ?? "";
  const mode = sp.mode === "live" ? "live" : "test";
  const brands = sp.brands ?? "";
  let returnUrl: URL | null = null;
  try {
    returnUrl = new URL(sp.return ?? "");
  } catch {
    returnUrl = null;
  }
  const valid = /^[0-9A-Za-z.]{8,64}$/.test(checkoutId) && /^[A-Z_ ]{3,80}$/.test(brands) && returnUrl?.origin === appOrigin;
  if (!valid || !returnUrl) {
    return <main className="flex min-h-screen items-center justify-center p-6"><p role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-700">رابط الدفع غير صالح.</p></main>;
  }
  const host = mode === "live" ? "https://eu-prod.oppwa.com" : "https://eu-test.oppwa.com";
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="mb-1 text-xl font-bold text-brand-700">إتمام الدفع</h1>
        <p className="mb-6 text-sm text-slate-500">الدفع آمن عبر HyperPay. لا نطّلع على بيانات بطاقتك.</p>
        <Script src={`${host}/v1/paymentWidgets.js?checkoutId=${encodeURIComponent(checkoutId)}`} strategy="afterInteractive" />
        <form action={returnUrl.toString()} className="paymentWidgets" data-brands={brands} />
      </div>
    </main>
  );
}
