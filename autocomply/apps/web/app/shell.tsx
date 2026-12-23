import Link from "next/link";
import { logoutAction } from "./actions";

/**
 * App shell with the module navigation (RTL). / إطار التطبيق مع قائمة الوحدات.
 */
const NAV = [
  { href: "/", label: "الرئيسية", icon: "◉" },
  { href: "/invoices", label: "الفوترة الإلكترونية", icon: "▤" },
  { href: "/tax", label: "الضريبة والزكاة", icon: "%" },
  { href: "/hr", label: "التأمينات ونطاقات والرواتب", icon: "☷" },
  { href: "/licenses", label: "التراخيص والإقامات", icon: "▣" },
  { href: "/banking", label: "البنوك والتدفق النقدي", icon: "⇄" },
  { href: "/assistant", label: "المساعد الذكي", icon: "✦" },
  { href: "/addons", label: "الخدمات الإضافية", icon: "＋" },
  { href: "/settings", label: "الإعدادات", icon: "⚙" },
] as const;

export function Shell({ active, title, actions, children }: { active: string; title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-screen lg:flex">
      <aside className="border-b border-slate-200 bg-white lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:shrink-0 lg:border-b-0 lg:border-e">
        <div className="flex items-center justify-between p-4 lg:block">
          <Link href="/" className="text-lg font-bold text-brand-700">AutoComply<span className="text-slate-400">.sa</span></Link>
          <form action={logoutAction} className="lg:hidden"><button className="text-sm text-slate-500">خروج</button></form>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible" aria-label="الوحدات">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active === n.href ? "page" : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm ${active === n.href ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-600 hover:bg-slate-100"}`}>
              <span aria-hidden className="w-4 text-center">{n.icon}</span>{n.label}
            </Link>
          ))}
        </nav>
        <form action={logoutAction} className="hidden p-3 lg:block"><button className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">تسجيل الخروج</button></form>
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-6">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{title}</h1>
          {actions}
        </header>
        {children}
      </main>
    </div>
  );
}

/** Shown when a section is outside the tenant's plan or role. / عند عدم توفر القسم في الخطة. */
export function Locked({ code }: { code: string }) {
  const msg = code === "ENTITLEMENT_FEATURE" ? "هذه الوحدة غير متاحة في خطتك الحالية. رقِّ خطتك لتفعيلها."
    : code === "ENTITLEMENT_INACTIVE" ? "الاشتراك منتهٍ — جدّد الاشتراك لمتابعة الاستخدام."
    : code === "FORBIDDEN" ? "لا تملك صلاحية الوصول إلى هذا القسم." : "تعذّر تحميل هذا القسم.";
  return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{msg}</p>;
}

export function Flash({ ok, error }: { ok?: string | undefined; error?: string | undefined }) {
  if (error) return <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>;
  if (ok) return <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{ok}</p>;
  return null;
}

export function Table({ head, children, empty }: { head: string[]; children: React.ReactNode; empty?: boolean }) {
  if (empty) return <p className="text-sm text-slate-500">لا توجد بيانات بعد.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-slate-500"><tr className="border-b border-slate-200 text-right">{head.map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-slate-100 [&_td]:px-2 [&_td]:py-2.5">{children}</tbody>
      </table>
    </div>
  );
}

export const SEVERITY_TONE: Record<string, string> = {
  HIGH: "border-rose-200 bg-rose-50 text-rose-900",
  MEDIUM: "border-amber-200 bg-amber-50 text-amber-900",
  LOW: "border-slate-200 bg-slate-50 text-slate-700",
};
