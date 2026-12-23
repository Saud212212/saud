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
  const madaCheckoutId = sp.madaCheckoutId ?? null;
  const method = madaCheckoutId && sp.method === "mada" ? "mada" : "card";
  let returnUrl: URL | null = null;
  try {
    returnUrl = new URL(sp.return ?? "");
  } catch {
    returnUrl = null;
  }
  const idOk = (v: string) => /^[0-9A-Za-z.]{8,64}$/.test(v);
  const valid = idOk(checkoutId) && (!madaCheckoutId || idOk(madaCheckoutId)) && /^[A-Z_ ]{3,80}$/.test(brands) && returnUrl?.origin === appOrigin;
  if (!valid || !returnUrl) {
    return <main className="flex min-h-screen items-center justify-center p-6"><p role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-700">رابط الدفع غير صالح.</p></main>;
  }
  const host = mode === "live" ? "https://eu-prod.oppwa.com" : "https://eu-test.oppwa.com";
  // One widget per page: the method tabs reload the page with the other checkout. / تبويب مدى أو البطاقة.
  const activeId = method === "mada" ? madaCheckoutId! : checkoutId;
  const activeBrands = method === "mada" ? "MADA" : brands;
  const tab = (m: "mada" | "card") => {
    const u = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
    u.set("method", m);
    return `?${u.toString()}`;
  };
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="mb-1 text-xl font-bold text-brand-700">إتمام الدفع</h1>
        <p className="mb-6 text-sm text-slate-500">الدفع آمن عبر HyperPay. لا نطّلع على بيانات بطاقتك.</p>
        {madaCheckoutId && (
          <nav className="mb-5 grid grid-cols-2 gap-2" aria-label="طريقة الدفع">
            {(["mada", "card"] as const).map((m) => (
              <a key={m} href={tab(m)} aria-current={method === m ? "page" : undefined}
                className={`rounded-lg border px-3 py-2 text-center text-sm ${method === m ? "border-brand-700 bg-brand-50 font-semibold text-brand-700" : "border-slate-300 text-slate-600"}`}>
                {m === "mada" ? "مدى" : "بطاقة ائتمانية / Apple Pay"}
              </a>
            ))}
          </nav>
        )}
        <Script key={activeId} src={`${host}/v1/paymentWidgets.js?checkoutId=${encodeURIComponent(activeId)}`} strategy="afterInteractive" />
        <form action={returnUrl.toString()} className="paymentWidgets" data-brands={activeBrands} />
      </div>
    </main>
  );
}
