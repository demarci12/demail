"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Alert } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";

type Factor = { id: string; status: string; friendly_name?: string };
type Enrolment = { id: string; qr: string; secret: string };

// TOTP enrollment, verification and removal through Supabase Auth MFA. No secret is stored by Demail.
export function MfaPanel({ mode }: { mode: "manage" | "enroll" | "challenge" }) {
  const t = useT();
  const router = useRouter();
  const [factors, setFactors] = useState<Factor[]>([]);
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [code, setCode] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await createClient().auth.mfa.listFactors();
    setFactors((data?.all ?? []).filter((f) => f.factor_type === "totp").map((f) => ({ id: f.id, status: f.status, friendly_name: f.friendly_name })));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the factor list from the auth service once on mount
    void load();
  }, [load]);

  const verified = factors.filter((f) => f.status === "verified");

  async function start() {
    setBusy(true);
    setFailed(false);
    const auth = createClient().auth;
    // A half-finished enrollment blocks a new one; drop unverified factors first.
    for (const f of factors.filter((x) => x.status !== "verified")) await auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await auth.mfa.enroll({ factorType: "totp" });
    setBusy(false);
    if (error || !data) return setFailed(true);
    setEnrolment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function verify(factorId: string) {
    setBusy(true);
    setFailed(false);
    const { error } = await createClient().auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) return setFailed(true);
    setCode("");
    setEnrolment(null);
    await load();
    router.refresh();
  }

  async function remove(factorId: string) {
    setBusy(true);
    setFailed(false);
    const { error } = await createClient().auth.mfa.unenroll({ factorId });
    setBusy(false);
    if (error) return setFailed(true);
    await load();
    router.refresh();
  }

  const codeForm = (factorId: string) => (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void verify(factorId);
      }}
    >
      <Field label={t("sec.code")}>
        <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
      </Field>
      <Button type="submit" disabled={busy}>
        {t("sec.verify")}
      </Button>
    </form>
  );

  return (
    <div className="flex flex-col gap-4">
      {mode === "enroll" && <Alert tone="info">{t("sec.needEnroll")}</Alert>}
      {mode === "challenge" && <Alert tone="info">{t("sec.needChallenge")}</Alert>}
      {failed && <Alert>{t("sec.failed")}</Alert>}
      {mode === "challenge" && verified[0] && codeForm(verified[0].id)}
      {mode !== "challenge" && (
        <>
          <h2 className="font-medium">{t("sec.factors")}</h2>
          {verified.length === 0 && !enrolment && <p className="text-sm text-slate-500">{t("sec.none")}</p>}
          <ul className="flex flex-col gap-2 text-sm">
            {verified.map((f) => (
              <li key={f.id} className="flex items-center gap-3">
                <span>{f.friendly_name || "Authenticator"}</span>
                <span className="text-emerald-700">{t("sec.verified")}</span>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => void remove(f.id)}>
                  {t("sec.remove")}
                </Button>
              </li>
            ))}
          </ul>
          {enrolment ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm">{t("sec.scan")}</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- a data URI from the auth service */}
              <img src={enrolment.qr} alt="" className="h-44 w-44 rounded border border-slate-200 bg-white p-2" />
              <p className="text-xs text-slate-600">
                {t("sec.secret")} <span className="font-mono">{enrolment.secret}</span>
              </p>
              {codeForm(enrolment.id)}
            </div>
          ) : (
            <div>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void start()}>
                {t("sec.enroll")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
