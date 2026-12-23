import type { MetadataRoute } from "next";
import { readBrand } from "@/lib/brand";

export const dynamic = "force-dynamic";

/** PWA manifest: installable on phones from the browser. / تثبيت المنصة كتطبيق من المتصفح. */
export default function manifest(): MetadataRoute.Manifest {
  const b = readBrand();
  return {
    name: `${b.name} — أتمتة الامتثال`,
    short_name: b.name,
    description: "الفوترة الإلكترونية والضريبة والتأمينات ونطاقات في مكان واحد",
    start_url: "/",
    display: "standalone",
    dir: "rtl",
    lang: "ar",
    background_color: "#f8fafc",
    theme_color: b.colors["700"],
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
