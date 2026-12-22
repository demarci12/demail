import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { aiEnv } from "@/lib/env";
import { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL } from "@/lib/ai/shared";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { addWarmupThread, removeAiKey, saveAiKey, saveAiSettings, testAi } from "./actions";
import { getT } from "@/lib/i18n/server";
export default async function AiSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: settings }, { data: usage }, { data: cred }, { data: poolRows }] = await Promise.all([
    supabase.from("ai_settings").select("*").eq("organization_id", org.id).maybeSingle(),
    supabase.from("ai_usage").select("source, calls").eq("organization_id", org.id).eq("day", today),
    createAdminClient().from("ai_credentials").select("key_hint").eq("organization_id", org.id).maybeSingle(),
    org.agency_id ? supabase.rpc("workspace_pool_usage", { p_org: org.id }) : Promise.resolve({ data: [] }),
  ]);
  const agencyKey = !!poolRows?.[0]?.agency_key_available;
  const instanceKey = !!aiEnv().AI_API_KEY;
  const enabled = settings?.enabled ?? false;
  const limit = settings?.daily_call_limit ?? 100;
  const callsToday = (usage ?? []).reduce((n, u) => n + u.calls, 0);
  const keySource = cred ? t("ai.keyWs", { hint: cred.key_hint }) : agencyKey ? t("ai.keyAgency") : instanceKey ? t("ai.keyInstance") : t("ai.keyNone");
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
      <Card className="flex flex-col gap-3 text-sm">
        <p>
          {t("ai.intro")}
        </p>
        <p className="text-slate-600">{t("ai.sent")}</p>
        <dl className="grid grid-cols-[10rem_1fr] gap-y-1">
          <dt className="text-slate-500">{t("ub.status")}</dt>
          <dd>{enabled ? t("ai.on") : t("ai.off")}</dd>
          <dt className="text-slate-500">{t("ai.classification")}</dt>
          <dd>{enabled && settings?.classify_replies ? t("ai.on") : t("ai.off")}</dd>
          <dt className="text-slate-500">{t("ai.key")}</dt>
          <dd>{keySource}</dd>
          <dt className="text-slate-500">{t("ai.calls")}</dt>
          <dd>
            {t("mb.usesOf", { uses: callsToday, max: limit })}
          </dd>
        </dl>
      </Card>
      {canManage && (
        <>
          <Card className="flex flex-col gap-3">
            <h2 className="text-[13px] font-semibold text-slate-900">{t("cm.settings")}</h2>
            <form action={saveAiSettings} className="flex flex-col gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="enabled" className="wb-check" defaultChecked={enabled} /> {t("ai.enabled")}
              </label>
              <label className="flex flex-col gap-0.5 text-sm">
                <span className="flex items-center gap-2">
                  <input type="checkbox" name="classify_replies" className="wb-check" defaultChecked={settings?.classify_replies ?? false} /> {t("ai.classify")}
                </span>
                <span className="pl-6 text-xs text-slate-500">{t("ai.classifyHint")}</span>
              </label>
              {/* Provider details matter only with a workspace key, so they stay one click away. */}
              <details className="flex flex-col gap-3">
              <summary className="cursor-pointer text-sm text-slate-600">{t("ai.advanced")}</summary>
              <div className="mt-3 flex flex-col gap-3">
              <Field label={t("ai.baseUrl")}>
                <Input name="base_url" defaultValue={settings?.base_url ?? ""} placeholder={DEFAULT_AI_BASE_URL} />
              </Field>
              <p className="-mt-2 text-xs text-slate-500">
                {t("ai.baseUrlHint")}
              </p>
              <Field label={t("ai.model")}>
                <Input name="model" defaultValue={settings?.model ?? ""} placeholder={DEFAULT_AI_MODEL} maxLength={100} />
              </Field>
              </div>
              </details>
              <Field label={t("ai.limit")}>
                <Input type="number" name="daily_call_limit" min={1} max={5000} defaultValue={limit} required />
              </Field>
              <div>
                <Button type="submit">{t("cm.saveSettings")}</Button>
              </div>
            </form>
          </Card>
          <Card className="flex flex-col gap-3">
            <h2 className="text-[13px] font-semibold text-slate-900">{t("ai.wsKey")}</h2>
            <p className="text-sm text-slate-600">
              {t("ai.wsKeyHint")}
            </p>
            <form action={saveAiKey} className="flex gap-2">
              <Input type="password" name="api_key" autoComplete="off" placeholder={t("ai.apiKey")} required />
              <Button type="submit">{t("ai.saveKey")}</Button>
            </form>
            <div className="flex gap-2">
              {cred && (
                <form action={removeAiKey}>
                  <Button type="submit" variant="danger">
                    {t("ai.removeKey")}
                  </Button>
                </form>
              )}
              <form action={testAi}>
                <Button type="submit" variant="secondary">
                  {t("ai.test")}
                </Button>
              </form>
            </div>
          </Card>
          {enabled && process.env.WARMUP_GENERATED_CONTENT === "true" && (
            <Card className="flex flex-col gap-3">
              <p className="text-sm text-slate-600">{t("ai.warmupHint")}</p>
              <form action={addWarmupThread}>
                <Button type="submit" variant="secondary">{t("ai.warmupGenerate")}</Button>
              </form>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
