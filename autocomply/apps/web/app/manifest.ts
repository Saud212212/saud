import type { MetadataRoute } from "next";

/** PWA manifest: installable on phones from the browser. / تثبيت المنصة كتطبيق من المتصفح. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AutoComply — أتمتة الامتثال",
    short_name: "AutoComply",
    description: "الفوترة الإلكترونية والضريبة والتأمينات ونطاقات في مكان واحد",
    start_url: "/",
    display: "standalone",
    dir: "rtl",
    lang: "ar",
    background_color: "#f8fafc",
    theme_color: "#065f46",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
