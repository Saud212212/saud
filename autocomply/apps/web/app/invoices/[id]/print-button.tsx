"use client";

/** Browser print (the page has print styles). / طباعة الفاتورة. */
export function PrintButton() {
  return <button onClick={() => window.print()} className="rounded-lg border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-100 print:hidden">طباعة / PDF</button>;
}
