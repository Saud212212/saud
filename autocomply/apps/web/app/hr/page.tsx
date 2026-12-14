import { tryApi } from "@/lib/api";
import { date, sar } from "@/lib/format";
import { msg } from "@/lib/messages";
import type { Employee, Nitaqat, PayrollRun } from "@/lib/types";
import { Badge, Card, Check, Field, Select, Stat, Submit } from "../components";
import { addEmployeeAction, approvePayrollAction, createPayrollAction, payPayrollAction, terminateEmployeeAction } from "../module-actions";
import { Flash, Locked, Shell, Table } from "../shell";
import { NitaqatSimulator } from "./simulator";

interface Gosi { employerTotal: number; employeeTotal: number; rows: { employeeId: string; fullName: string; rateTableId: string; contributoryWage: number; employerTotal: number; employeeTotal: number }[]; mismatches: { employeeId: string; kind: string; paid: number; registered: number | null }[] }

const MISMATCH_AR: Record<string, string> = { UNDER_REGISTERED: "الأجر المسجل في التأمينات أقل من المدفوع", OVER_REGISTERED: "الأجر المسجل أعلى من المدفوع", NOT_REGISTERED: "غير مسجل في التأمينات" };
const RUN_AR: Record<string, [string, string]> = { DRAFT: ["مسودة", "bg-slate-100 text-slate-700"], APPROVED: ["معتمد", "bg-sky-100 text-sky-800"], PAID: ["مصروف", "bg-emerald-100 text-emerald-800"] };

/** HR compliance: GOSI, Nitaqat, payroll & WPS. / التأمينات ونطاقات والرواتب. */
export default async function HrPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const [emps, gosi, nit, runs] = await Promise.all([
    tryApi<{ items: Employee[] }>("/v1/hr/employees", "/hr"), tryApi<Gosi>("/v1/hr/gosi", "/hr"), tryApi<Nitaqat>("/v1/hr/nitaqat", "/hr"), tryApi<{ items: PayrollRun[] }>("/v1/hr/payroll", "/hr"),
  ]);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const names = new Map(emps.ok ? emps.data.items.map((e) => [e.id, e.fullName]) : []);
  return (
    <Shell active="/hr" title="التأمينات ونطاقات والرواتب">
      <Flash {...msg(sp)} />
      {!emps.ok ? <Locked code={emps.code} /> : (<>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="الموظفون النشطون" value={String(emps.data.items.length)} />
          {gosi.ok && <Stat label="اشتراكات التأمينات الشهرية (صاحب العمل)" value={sar(gosi.data.employerTotal)} />}
          {gosi.ok && <Stat label="حصة الموظفين" value={sar(gosi.data.employeeTotal)} />}
          {nit.ok && <Stat label="نسبة التوطين" value={`${nit.data.ratePct}٪`} hint={nit.data.bandLabelAr ? `النطاق: ${nit.data.bandLabelAr}` : "أدخل حدود النطاقات من قوى في الإعدادات"} />}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <Card title="نطاقات" className="lg:col-span-2">
            {!nit.ok ? <Locked code={nit.code} /> : (<>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><dt className="text-slate-500">السعوديون (مرجّح)</dt><dd className="num font-bold">{nit.data.weightedNationals}</dd></div>
                <div><dt className="text-slate-500">غير السعوديين</dt><dd className="num font-bold">{nit.data.expatWorkers}</dd></div>
                <div><dt className="text-slate-500">للنطاق التالي</dt><dd className="num font-bold">{nit.data.saudisNeededForNextBand ?? "—"}</dd></div>
                <div><dt className="text-slate-500">هامش قبل الانخفاض</dt><dd className="num font-bold">{nit.data.bufferBeforeDowngrade ?? "—"}</dd></div>
              </dl>
              {nit.data.recommendations.length > 0 && <ul className="mt-4 space-y-2 text-sm">{nit.data.recommendations.map((r) => <li key={r.code} className="rounded-lg bg-sky-50 p-3 text-sky-900">{r.messageAr}</li>)}</ul>}
              <NitaqatSimulator />
            </>)}
          </Card>
          <Card title="مطابقة الأجور مع التأمينات">
            {!gosi.ok ? <Locked code={gosi.code} /> : gosi.data.mismatches.length === 0 ? <p className="text-sm text-emerald-700">كل الأجور مطابقة.</p> : (
              <ul className="space-y-2 text-sm">{gosi.data.mismatches.map((m) => (
                <li key={m.employeeId} className="rounded-lg bg-amber-50 p-3 text-amber-900"><p className="font-medium">{names.get(m.employeeId)}</p><p>{MISMATCH_AR[m.kind]}: المدفوع {sar(m.paid)}{m.registered !== null ? ` / المسجل ${sar(m.registered)}` : ""}</p></li>
              ))}</ul>
            )}
            {gosi.ok && <a href="/download?p=/v1/hr/gosi/file" className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">تنزيل كشف الاشتراكات (CSV)</a>}
          </Card>
        </div>

        <Card title="الموظفون" className="mt-6">
          <Table head={["الاسم", "الجنسية", "الأجر (أساسي + سكن)", "جدول التأمينات", "حصة صاحب العمل", "انتهاء الإقامة", ""]} empty={emps.data.items.length === 0}>
            {emps.data.items.map((e) => {
              const g = gosi.ok ? gosi.data.rows.find((r) => r.employeeId === e.id) : undefined;
              return (
                <tr key={e.id}>
                  <td>{e.fullName}<span className="block text-xs text-slate-400">{e.jobTitle ?? ""}</span></td>
                  <td>{e.nationality === "SAUDI" ? "سعودي" : e.gccNational ? "خليجي" : "غير سعودي"}</td>
                  <td className="num">{sar(e.basicWage + e.housingAllowance)}</td>
                  <td className="text-xs">{!g ? "—" : g.rateTableId === "legacy" ? "النظام السابق" : `النظام الجديد (${Number(g.rateTableId.replace("new-law-", "")) / 100}٪ معاشات)`}</td>
                  <td className="num">{g ? sar(g.employerTotal) : "—"}</td>
                  <td>{e.iqamaExpiry ? date(e.iqamaExpiry) : "—"}</td>
                  <td>
                    <form action={terminateEmployeeAction} className="flex items-center gap-1">
                      <input type="hidden" name="id" value={e.id} />
                      <input type="date" name="terminatedAt" required aria-label="تاريخ انتهاء الخدمة" className="rounded border border-slate-300 px-1 py-0.5 text-xs" />
                      <button className="text-xs text-rose-700 hover:underline">إنهاء الخدمة</button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </Table>
          <details className="mt-5 rounded-lg border border-slate-200 p-4">
            <summary className="cursor-pointer font-medium text-brand-700">+ إضافة موظف</summary>
            <form action={addEmployeeAction} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="الاسم الكامل" name="fullName" />
              <Select label="الجنسية" name="nationality" options={[["SAUDI", "سعودي"], ["NON_SAUDI", "غير سعودي"]]} />
              <Field label="رقم الهوية / الإقامة" name="nationalId" pattern="[12][0-9]{9}" dir="ltr" required={false} />
              <Field label="الأجر الأساسي (ريال)" name="basicWage" type="number" step="0.01" min="0" dir="ltr" />
              <Field label="بدل السكن" name="housingAllowance" type="number" step="0.01" min="0" dir="ltr" required={false} />
              <Field label="بدلات أخرى" name="otherAllowances" type="number" step="0.01" min="0" dir="ltr" required={false} />
              <Field label="الآيبان" name="iban" placeholder="SA…" dir="ltr" required={false} />
              <Field label="المسمى الوظيفي" name="jobTitle" required={false} />
              <Field label="تاريخ المباشرة" name="hireDate" type="date" />
              <Field label="الأجر المسجّل في التأمينات" name="gosiRegisteredWage" type="number" step="0.01" min="0" dir="ltr" required={false} />
              <Field label="تاريخ أول تسجيل في التأمينات" name="gosiFirstRegisteredAt" type="date" required={false} />
              <Field label="انتهاء الإقامة" name="iqamaExpiry" type="date" required={false} />
              <Field label="انتهاء رخصة العمل" name="workPermitExpiry" type="date" required={false} />
              <Field label="نهاية العقد" name="contractEndDate" type="date" required={false} />
              <div className="flex flex-col justify-end gap-2"><Check label="مواطن خليجي" name="gccNational" /><Check label="من ذوي الإعاقة" name="disabled" /></div>
              <div className="sm:col-span-2 lg:col-span-3"><Submit>حفظ الموظف</Submit></div>
            </form>
          </details>
        </Card>

        <Card title="مسيرات الرواتب وحماية الأجور" className="mt-6">
          {!runs.ok ? <Locked code={runs.code} /> : (<>
            <form action={createPayrollAction} className="mb-4 flex flex-wrap items-end gap-3">
              <Field label="الشهر" name="period" type="month" defaultValue={thisMonth} />
              <Submit>إنشاء مسير</Submit>
            </form>
            <Table head={["الشهر", "الموظفون", "صافي الرواتب", "الحالة", "إجراءات"]} empty={runs.data.items.length === 0}>
              {runs.data.items.map((r) => (
                <tr key={r.id}>
                  <td className="num">{r.period}</td>
                  <td className="num">{r.items.length}</td>
                  <td className="num">{sar(r.items.reduce((s, i) => s + i.net, 0))}</td>
                  <td><Badge label={RUN_AR[r.status]![0]} tone={RUN_AR[r.status]![1]} />{r.paidAt && <span className="ms-2 text-xs text-slate-500">{date(r.paidAt)}</span>}</td>
                  <td className="flex flex-wrap items-center gap-2">
                    {r.status === "DRAFT" && <form action={approvePayrollAction}><input type="hidden" name="id" value={r.id} /><button className="text-sm text-brand-700 hover:underline">اعتماد</button></form>}
                    {r.status === "APPROVED" && (
                      <form action={payPayrollAction} className="flex items-center gap-1">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="date" name="paidAt" required aria-label="تاريخ الصرف" className="rounded border border-slate-300 px-1 py-0.5 text-xs" />
                        <button className="text-sm text-brand-700 hover:underline">تسجيل الصرف</button>
                      </form>
                    )}
                    {r.status !== "DRAFT" && <a className="text-sm text-brand-700 hover:underline" href={`/download?p=/v1/hr/payroll/${r.id}/wps-file`}>ملف الرواتب (WPS)</a>}
                  </td>
                </tr>
              ))}
            </Table>
          </>)}
        </Card>
      </>)}
    </Shell>
  );
}
