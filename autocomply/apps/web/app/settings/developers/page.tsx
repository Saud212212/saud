import { API_URL } from "@/lib/api";
import { Card } from "../../components";
import { Shell } from "../../shell";

interface Schema { type?: string | string[]; enum?: string[]; description?: string; properties?: Record<string, Schema>; items?: Schema; required?: string[]; anyOf?: Schema[]; $ref?: string; maxLength?: number; pattern?: string; default?: unknown }
interface Op { operationId: string; summary: string; description?: string; requestBody?: { content: Record<string, { schema: Schema }> }; responses: Record<string, { description: string }> }
interface Spec { info: { description: string }; servers: { url: string }[]; paths: Record<string, Record<string, Op>>; components: { schemas: Record<string, Schema> } }

const typeOf = (s: Schema): string => {
  if (s.$ref) return s.$ref.split("/").pop() ?? "";
  if (s.enum) return s.enum.join(" | ");
  if (s.anyOf) return s.anyOf.map(typeOf).join(" | ");
  if (s.type === "array" && s.items) return `${typeOf(s.items)}[]`;
  return Array.isArray(s.type) ? s.type.join(" | ") : (s.type ?? "any");
};

/** Field table for an object schema, nested objects indented. / جدول الحقول. */
function Fields({ schema, prefix = "" }: { schema: Schema; prefix?: string }) {
  const rows: React.ReactNode[] = [];
  const walk = (s: Schema, p: string) => {
    for (const [k, v] of Object.entries(s.properties ?? {})) {
      const name = `${p}${k}`;
      rows.push(
        <tr key={name}>
          <td dir="ltr" className="text-left font-mono text-xs">{name}{s.required?.includes(k) ? " *" : ""}</td>
          <td dir="ltr" className="text-left font-mono text-xs text-slate-600">{v.type === "object" || (v.type === "array" && v.items?.type === "object") ? (v.type === "array" ? "object[]" : "object") : typeOf(v)}</td>
          <td dir="ltr" className="text-left text-xs text-slate-500">{[v.description, v.pattern && `pattern ${v.pattern}`, v.default !== undefined && `default ${JSON.stringify(v.default)}`].filter(Boolean).join(" · ")}</td>
        </tr>,
      );
      if (v.type === "object") walk(v, `${name}.`);
      if (v.type === "array" && v.items?.type === "object") walk(v.items, `${name}[].`);
    }
  };
  walk(schema, prefix);
  return <table dir="ltr" className="w-full text-left text-sm [&_td]:border-t [&_td]:border-slate-100 [&_td]:px-2 [&_td]:py-1.5"><tbody>{rows}</tbody></table>;
}

const example = (base: string) => `curl -X POST ${base}/v1/invoices \\
  -H "Authorization: Bearer ak_live_…" \\
  -H "Content-Type: application/json" \\
  -d '{"profile":"simplified","lines":[{"name":"قهوة","quantity":2,"unitPrice":"15.00"}]}'`;

/** Integration API reference rendered from the live OpenAPI document. / توثيق واجهة الربط. */
export default async function DevelopersPage() {
  const spec = (await (await fetch(`${API_URL}/v1/openapi.json`, { cache: "no-store" })).json()) as Spec;
  // Public base URL as the API advertises it (API_URL may be an internal address). / العنوان العام.
  const base = spec.servers[0]?.url ?? API_URL;
  return (
    <Shell active="/settings" title="توثيق واجهة الربط (API)">
      <Card title="البدء">
        <ol className="list-decimal space-y-1 pr-5 text-sm text-slate-700">
          <li>أنشئ مفتاح ربط من <a href="/settings" className="text-brand-700 hover:underline">الإعدادات</a> (خطة المؤسسات).</li>
          <li>أرسل المفتاح في ترويسة <code dir="ltr">Authorization: Bearer ak_live_…</code>.</li>
          <li>المبالغ في الطلب بالريال (<code dir="ltr">&quot;15.00&quot;</code>)، وفي الرد بالهللات (<code dir="ltr">1500</code>).</li>
        </ol>
        <pre dir="ltr" className="mt-4 overflow-x-auto rounded-lg bg-slate-900 p-4 text-left text-xs text-slate-100">{example(base)}</pre>
        <p className="mt-3 text-sm"><a href={`${base}/v1/openapi.json`} className="text-brand-700 hover:underline">تنزيل ملف OpenAPI 3.1</a> لاستيراده في Postman أو توليد عميل برمجي.</p>
      </Card>
      {Object.entries(spec.paths).flatMap(([path, ops]) => Object.entries(ops).map(([method, op]) => {
        const body = op.requestBody?.content["application/json"]?.schema;
        return (
          <Card key={op.operationId} title={op.summary} className="mt-6">
            <p dir="ltr" className="text-left font-mono text-sm"><span className="font-bold text-brand-700">{method.toUpperCase()}</span> {path}</p>
            {op.description && <p dir="ltr" className="mt-2 text-left text-sm text-slate-600">{op.description}</p>}
            {body && <><h3 className="mt-4 mb-1 text-sm font-semibold">حقول الطلب (* إلزامي)</h3><Fields schema={body} /></>}
            <h3 className="mt-4 mb-1 text-sm font-semibold">الردود</h3>
            <ul dir="ltr" className="space-y-0.5 text-left text-xs text-slate-600">
              {Object.entries(op.responses).map(([code, r]) => <li key={code}><span className="font-mono font-semibold">{code}</span> {r.description}</li>)}
            </ul>
          </Card>
        );
      }))}
      {spec.components.schemas.Invoice && (
        <Card title="كائن الفاتورة (Invoice)" className="mt-6"><Fields schema={spec.components.schemas.Invoice} /></Card>
      )}
    </Shell>
  );
}
