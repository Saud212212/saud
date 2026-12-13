/** Shared presentational components. / مكوّنات العرض المشتركة. */
export function Card({ title, children, className = "" }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
      {title && <h2 className="mb-4 text-sm font-semibold text-slate-500">{title}</h2>}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <p className="text-sm text-slate-500">{label}</p>
      <p className="num mt-2 text-right text-2xl font-bold text-slate-900">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </Card>
  );
}

/** Circular gauge for the compliance health score. / مقياس دائري لمؤشر الامتثال. */
export function HealthGauge({ score }: { score: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const color = score >= 80 ? "#047857" : score >= 50 ? "#b45309" : "#be123c";
  const label = score >= 80 ? "ممتاز" : score >= 50 ? "يحتاج انتباه" : "خطر غرامات";
  return (
    <div className="flex items-center gap-5">
      <svg width="128" height="128" viewBox="0 0 128 128" role="img" aria-label={`مؤشر الامتثال ${score} من 100`}>
        <circle cx="64" cy="64" r={r} fill="none" stroke="#e2e8f0" strokeWidth="12" />
        <circle cx="64" cy="64" r={r} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 64 64)" />
        <text x="64" y="70" textAnchor="middle" fontSize="28" fontWeight="700" fill="#0f172a">{score}</text>
      </svg>
      <div>
        <p className="text-lg font-bold" style={{ color }}>{label}</p>
        <p className="text-sm text-slate-500">مؤشر صحة الامتثال من 100</p>
      </div>
    </div>
  );
}

export function Badge({ label, tone }: { label: string; tone: string }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{label}</span>;
}

export function Field({ label, name, type = "text", required = true, placeholder, pattern, defaultValue, dir }: {
  label: string; name: string; type?: string; required?: boolean; placeholder?: string; pattern?: string; defaultValue?: string; dir?: "ltr" | "rtl";
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      <input name={name} type={type} required={required} placeholder={placeholder} pattern={pattern} defaultValue={defaultValue} dir={dir}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100" />
    </label>
  );
}
