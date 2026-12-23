import { api } from "@/lib/api";
import { Card } from "../../components";
import { Shell } from "../../shell";
import { DisableMfa, EnableMfa } from "./mfa";

/** Account security: TOTP two-factor authentication. / أمان الحساب: التحقق الثنائي. */
export default async function SecurityPage() {
  const mfa = await api<{ enabled: boolean; recoveryCodesLeft: number }>("/v1/auth/mfa", { returnTo: "/settings/security" });
  return (
    <Shell active="/settings" title="أمان الحساب">
      <Card title="التحقق الثنائي (2FA)">
        <p className="mb-4 text-sm text-slate-600">
          الحالة: <span className="font-semibold">{mfa.enabled ? "مفعّل" : "غير مفعّل"}</span>
          {mfa.enabled && <> · رموز الاسترداد المتبقية: <span className="num font-semibold">{mfa.recoveryCodesLeft}</span></>}
        </p>
        {mfa.enabled ? <DisableMfa /> : <EnableMfa />}
      </Card>
    </Shell>
  );
}
