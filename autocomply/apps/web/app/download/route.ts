import { apiRaw } from "@/lib/api";

/**
 * Authenticated file downloads (CSV/XML) proxied from the API. Only whitelisted paths.
 * تنزيل الملفات من الواجهة الخلفية لمسارات محددة فقط.
 */
const ALLOWED = [
  /^\/v1\/hr\/gosi\/file$/,
  /^\/v1\/hr\/payroll\/[0-9a-f-]{36}\/wps-file$/,
  /^\/v1\/invoices\/[0-9a-f-]{36}\/xml$/,
];

export async function GET(req: Request) {
  const path = new URL(req.url).searchParams.get("p") ?? "";
  if (!ALLOWED.some((r) => r.test(path))) return new Response("Not found", { status: 404 });
  const res = await apiRaw(path);
  if (!res.ok) return new Response("Download failed", { status: res.status });
  const headers = new Headers();
  for (const h of ["content-type", "content-disposition"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("cache-control", "no-store");
  return new Response(res.body, { status: 200, headers });
}
