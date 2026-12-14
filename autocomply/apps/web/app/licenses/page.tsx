import { tryApi } from "@/lib/api";
import { date } from "@/lib/format";
import { msg } from "@/lib/messages";
import type { LicenseRow } from "@/lib/types";
import { Badge, Card, Field, Select, Stat, Submit } from "../components";
import { addLicenseAction, deleteLicenseAction } from "../module-actions";
import { Flash, Locked, Shell, Table } from "../shell";

const STATUS: Record<string, [string, string]> = {
  EXPIRED: ["منتهٍ", "bg-rose-100 text-rose-800"], CRITICAL: ["خلال 15 يوماً", "bg-rose-100 text-rose-800"],
  WARNING: ["خلال 30 يوماً", "bg-amber-100 text-amber-800"], UPCOMING: ["خلال 90 يوماً", "bg-sky-100 text-sky-800"], OK: ["ساري", "bg-emerald-100 text-emerald-800"],
};

/** Licences, iqamas and work permits. / التراخيص والإقامات. */
export default async function LicensesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const r = await tryApi<{ rows: LicenseRow[]; expired: number; critical: number; warning: number; upcoming: number }>("/v1/licenses", "/licenses");
  return (
    <Shell active="/licenses" title="التراخيص والإقامات">
      <Flash {...msg(sp)} />
      {!r.ok ? <Locked code={r.code} /> : (<>
        <div className="grid gap-4 sm:grid-cols-4">
          <Stat label="منتهية" value={String(r.data.expired)} /><Stat label="خلال 15 يوماً" value={String(r.data.critical)} />
          <Stat label="خلال 30 يوماً" value={String(r.data.warning)} /><Stat label="خلال 90 يوماً" value={String(r.data.upcoming)} />
        </div>
        <Card title="كل التراخيص والإقامات" className="mt-6">
          <Table head={["النوع", "الاسم", "الرقم", "ينتهي في", "الحالة", ""]} empty={r.data.rows.length === 0}>
            {r.data.rows.map((l) => (
              <tr key={l.id}>
                <td>{l.labelAr}</td><td>{l.name}</td><td className="num">{l.number ?? "—"}</td><td>{date(l.expiresAt)}</td>
                <td><Badge label={l.status === "EXPIRED" ? `منتهٍ منذ ${-l.daysLeft} يوم` : STATUS[l.status]![0]} tone={STATUS[l.status]![1]} /></td>
                <td>{l.editable && <form action={deleteLicenseAction}><input type="hidden" name="id" value={l.id} /><button className="text-xs text-rose-700 hover:underline">حذف</button></form>}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-xs text-slate-500">الإقامات ورخص العمل تُقرأ تلقائياً من بيانات الموظفين. التنبيه قبل 90 و60 و30 و15 و7 أيام ويوم واحد.</p>
        </Card>
        <Card title="إضافة ترخيص" className="mt-6">
          <form action={addLicenseAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Select label="النوع" name="type" options={[["COMMERCIAL_REGISTRATION", "السجل التجاري"], ["CHAMBER", "اشتراك الغرفة التجارية"], ["MUNICIPALITY", "رخصة البلدية (بلدي)"], ["CIVIL_DEFENSE", "شهادة الدفاع المدني"], ["OTHER", "ترخيص آخر"]]} />
            <Field label="الاسم / الفرع" name="name" />
            <Field label="الرقم" name="number" dir="ltr" required={false} />
            <Field label="الجهة المصدرة" name="issuer" required={false} />
            <Field label="تاريخ الانتهاء" name="expiresAt" type="date" />
            <div className="flex items-end"><Submit>حفظ</Submit></div>
          </form>
        </Card>
      </>)}
    </Shell>
  );
}
