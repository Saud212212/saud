"use client";

import { useActionState } from "react";
import { ERROR_AR } from "@/lib/messages";
import { chatAction, type ChatState } from "../module-actions";

const SUGGESTIONS = ["متى موعد إقرار ضريبة القيمة المضافة؟", "كيف يُحتسب السعودي في نطاقات إذا كان راتبه 3,500؟", "ما نسبة ضريبة الاستقطاع على الإتاوات؟", "كم مكافأة نهاية الخدمة عند الاستقالة بعد 4 سنوات؟"];

/** Chat with the grounded compliance assistant. / محادثة مع مساعد الامتثال. */
export function Chat() {
  const [state, action, pending] = useActionState<ChatState, FormData>(chatAction, { messages: [] });
  return (
    <div>
      <div className="mb-4 max-h-[28rem] space-y-3 overflow-y-auto" aria-live="polite">
        {state.messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((q) => (
              <form key={q} action={action}><input type="hidden" name="question" value={q} /><button className="rounded-full border border-slate-300 px-3 py-1 text-xs hover:bg-slate-100">{q}</button></form>
            ))}
          </div>
        )}
        {state.messages.map((m, i) => (
          <div key={i} className={`rounded-xl p-3 text-sm ${m.role === "user" ? "ms-10 bg-brand-50" : "me-10 bg-slate-100"}`}>
            <p className="whitespace-pre-line">{m.content}</p>
            {m.sources && m.sources.length > 0 && (
              <p className="mt-2 text-xs text-slate-500">المصادر: {m.sources.map((s, j) => <a key={j} href={s.url} target="_blank" rel="noopener noreferrer" className="me-2 underline">{s.title}</a>)}</p>
            )}
          </div>
        ))}
        {pending && <p className="text-sm text-slate-500">يكتب…</p>}
      </div>
      {state.error && <p role="alert" className="mb-2 text-sm text-rose-700">{ERROR_AR[state.error] ?? "تعذّر الحصول على إجابة"}</p>}
      <form action={action} className="flex gap-2">
        <input name="question" required minLength={2} maxLength={1000} placeholder="اكتب سؤالك…" className="flex-1 rounded-lg border border-slate-300 px-3 py-2" />
        <button disabled={pending} className="rounded-lg bg-brand-700 px-4 py-2 font-semibold text-white hover:bg-brand-900 disabled:opacity-60">إرسال</button>
      </form>
      <p className="mt-2 text-xs text-slate-400">الإجابات مبنية على مصادر رسمية وبيانات منشأتك، وليست استشارة قانونية ملزمة.</p>
    </div>
  );
}
