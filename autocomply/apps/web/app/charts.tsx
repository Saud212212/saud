"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/**
 * Monthly charts for the dashboard. Colours: validated categorical slots 1 (blue) and 2 (orange);
 * one y-axis per chart (sales and VAT are separate charts, never a dual axis).
 * الرسوم البيانية الشهرية للوحة التحكم.
 */
export interface MonthPoint { month: string; invoices: number; sales: number; vat: number; collected: number }

const SERIES = { sales: "#257de0", collected: "#f47230" } as const;
const MONTHS_AR = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const label = (m: string) => `${MONTHS_AR[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(2, 4)}`;
const sar = (halalas: number) => (halalas / 100).toLocaleString("ar-SA", { maximumFractionDigits: 0 });
const compact = (halalas: number) => (halalas / 100).toLocaleString("ar-SA", { notation: "compact", maximumFractionDigits: 1 });
const axis = { stroke: "#666666", fontSize: 12, tickLine: false, axisLine: false } as const;

function Tip({ active, payload, label: l }: { active?: boolean; payload?: { name?: string; value?: number; color?: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold text-slate-800">{label(l ?? "")}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-slate-700">
          <span className="inline-block h-2 w-2 rounded-sm" style={{ background: p.color }} />
          {p.name}: <span className="num font-semibold">{sar(p.value ?? 0)} ر.س</span>
        </p>
      ))}
    </div>
  );
}

export function SalesChart({ data }: { data: MonthPoint[] }) {
  return (
    <div dir="ltr" className="h-64">
      <ResponsiveContainer>
        <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="month" tickFormatter={label} {...axis} reversed />
          <YAxis tickFormatter={compact} {...axis} orientation="right" width={48} />
          <Tooltip content={<Tip />} cursor={{ fill: "#f1f5f9" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} iconType="square" formatter={(v: string) => <span style={{ color: "#334155" }}>{v}</span>} />
          <Bar dataKey="sales" name="المبيعات (بدون ضريبة)" fill={SERIES.sales} radius={[4, 4, 0, 0]} maxBarSize={18} />
          <Bar dataKey="collected" name="المحصّل" fill={SERIES.collected} radius={[4, 4, 0, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function VatChart({ data }: { data: MonthPoint[] }) {
  return (
    <div dir="ltr" className="h-64">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="month" tickFormatter={label} {...axis} reversed />
          <YAxis tickFormatter={compact} {...axis} orientation="right" width={48} />
          <Tooltip content={<Tip />} cursor={{ fill: "#f1f5f9" }} />
          <Bar dataKey="vat" name="ضريبة المخرجات" fill={SERIES.sales} radius={[4, 4, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Table view of the same numbers (accessibility). / عرض جدولي للبيانات نفسها. */
export function SeriesTable({ data }: { data: MonthPoint[] }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-slate-500">عرض الأرقام كجدول</summary>
      <table className="mt-2 w-full text-start">
        <thead className="text-slate-500"><tr><th className="py-1 text-start">الشهر</th><th className="text-start">الفواتير</th><th className="text-start">المبيعات</th><th className="text-start">الضريبة</th><th className="text-start">المحصّل</th></tr></thead>
        <tbody className="num">
          {data.map((m) => (
            <tr key={m.month} className="border-t border-slate-100"><td className="py-1">{label(m.month)}</td><td>{m.invoices}</td><td>{sar(m.sales)}</td><td>{sar(m.vat)}</td><td>{sar(m.collected)}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
