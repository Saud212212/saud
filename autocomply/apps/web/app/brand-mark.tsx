import { readBrand } from "@/lib/brand";

/**
 * The deployment's name or logo (server component, reads the environment per request).
 * اسم الجهة أو شعارها حسب إعدادات النشر.
 */
export function BrandMark({ size = "sm" }: { size?: "sm" | "lg" }) {
  const b = readBrand();
  const text = size === "lg" ? "text-3xl" : "text-lg";
  if (b.logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- partner logos are arbitrary hosts
    return <img src={b.logoUrl} alt={b.name} className={size === "lg" ? "h-12 w-auto" : "h-8 w-auto"} />;
  }
  return <span className={`${text} font-bold text-brand-700`}>{b.name}{b.suffix && <span className="text-slate-400">{b.suffix}</span>}</span>;
}
