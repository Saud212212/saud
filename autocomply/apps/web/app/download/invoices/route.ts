import { apiRaw } from "@/lib/api";

/**
 * Invoice export (ZIP) for a period, proxied from the API with the session cookie.
 * تصدير فواتير فترة كملف ZIP.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  if (!DAY.test(from) || !DAY.test(to)) return new Response("Bad dates", { status: 400 });
  const res = await apiRaw(`/v1/invoices/export?from=${from}&to=${to}`);
  if (!res.ok) {
    const code = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "EXPORT_FAILED";
    return Response.redirect(new URL(`/invoices?error=${encodeURIComponent(code)}`, req.url), 303);
  }
  const headers = new Headers({ "cache-control": "no-store" });
  for (const h of ["content-type", "content-disposition"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(res.body, { status: 200, headers });
}
