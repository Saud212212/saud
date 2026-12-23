"use client";

import { useActionState } from "react";
import { ERROR_AR } from "@/lib/messages";
import { simulateNitaqatAction, type SimState } from "../module-actions";

const BAND_AR: Record<string, string> = { RED: "أحمر", LOW_GREEN: "أخضر منخفض", MID_GREEN: "أخضر متوسط", HIGH_GREEN: "أخضر مرتفع", PLATINUM: "بلاتيني" };

/** "What if we hire…" simulator. / محاكاة أثر التوظيف على النطاق. */
export function NitaqatSimulator() {
  const [state, action, pending] = useActionState<SimState, FormData>(simulateNitaqatAction, {});
  return (
    <form action={action} className="mt-5 rounded-lg border border-slate-200 p-4">
      <p className="mb-3 text-sm font-medium">محاكاة: ماذا لو وظّفنا؟</p>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label>سعوديون<input name="saudis" type="number" min="0" max="200" defaultValue="1" className="ms-2 w-20 rounded border border-slate-300 px-2 py-1" /></label>
        <label>بأجر<input name="wage" type="number" min="0" step="0.01" defaultValue="4000" dir="ltr" className="ms-2 w-28 rounded border border-slate-300 px-2 py-1" /></label>
        <label>غير سعوديين<input name="expats" type="number" min="0" max="200" defaultValue="0" className="ms-2 w-20 rounded border border-slate-300 px-2 py-1" /></label>
        <button disabled={pending} className="rounded-lg border border-brand-600 px-3 py-1.5 text-brand-700 hover:bg-brand-50 disabled:opacity-60">احسب</button>
      </div>
      {state.error && <p role="alert" className="mt-3 text-sm text-rose-700">{ERROR_AR[state.error] ?? "تعذّرت المحاكاة"}</p>}
      {state.result && (
        <p className="mt-3 text-sm">
          من <span className="num font-semibold">{state.result.before.ratePct}٪</span> ({BAND_AR[state.result.before.band ?? ""] ?? "غير محدد"}) إلى{" "}
          <span className="num font-semibold">{state.result.after.ratePct}٪</span> ({BAND_AR[state.result.after.band ?? ""] ?? "غير محدد"})
          {state.result.bandChanged && <span className="ms-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">يتغير النطاق</span>}
        </p>
      )}
    </form>
  );
}
