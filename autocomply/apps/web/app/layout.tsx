import type { Metadata } from "next";
import { connection } from "next/server";
import { brandCss, readBrand } from "@/lib/brand";
import "./globals.css";

/** Branding comes from the server environment at request time (white-label deployments). */
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const b = readBrand();
  return {
    title: `${b.name} — أتمتة الامتثال`,
    description: "منصة أتمتة الامتثال للمنشآت السعودية: الفوترة الإلكترونية، الضريبة، التأمينات",
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const b = readBrand();
  return (
    <html lang="ar" dir="rtl">
      <head>
        {/* Generated hex values only (see lib/brand.ts). / قيم ألوان مولّدة فقط. */}
        {b.whiteLabel || process.env.BRAND_COLOR ? <style>{brandCss(b)}</style> : null}
        <meta name="theme-color" content={b.colors["700"]} />
      </head>
      <body className="min-h-screen font-sans">
        {children}
        {b.supportEmail && <footer className="p-4 text-center text-xs text-slate-500">الدعم: <a href={`mailto:${b.supportEmail}`} className="underline">{b.supportEmail}</a></footer>}
      </body>
    </html>
  );
}
