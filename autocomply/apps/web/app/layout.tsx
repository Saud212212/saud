import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AutoComply — أتمتة الامتثال",
  description: "منصة أتمتة الامتثال للمنشآت السعودية: الفوترة الإلكترونية، الضريبة، التأمينات",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
