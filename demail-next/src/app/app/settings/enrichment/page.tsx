import { getOrgContext } from "@/lib/org";
import { redirect } from "next/navigation";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Field, Input, Select } from "@/components/ui/input";
import { createAdminClient } from "@/lib/supabase/admin";
import { getT } from "@/lib/i18n/server";
import { addProvider, moveProvider, removeProvider, saveEnrichmentSettings, toggleProvider } from "./actions";

type Row = { id: string; role: string; kind: string; label: string; base_url: string | null; enabled: boolean };
const KIND_NAME: Record<string, string> = { hunter: "Hunter", apollo: "Apollo", millionverifier: "MillionVerifier" };

async function ProviderList({ rows, hints, canManage }: { rows: Row[]; hints: Map<string, string>; canManage: boolean }) {
  const t = await getT();
  const kindName = (k: string) => (k === "http" ? t("en.http") : (KIND_NAME[k] ?? k));
  if (rows.length === 0) return <p className="text-sm text-slate-500">{t("en.none")}</p>;
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {rows.map((p, i) => (
        <li key={p.id} className="flex flex-wrap items-center gap-2 rounded border border-slate-200 px-3 py-2">
          <span className="w-5 text-slate-500">{i + 1}.</span>
          <span className="font-medium">{p.label}</span>
          <span className="text-slate-500">
            {t("en.keyEnd", { kind: kindName(p.kind), hint: hints.get(p.id) ?? "?" })}
            {p.base_url ? `, ${p.base_url}` : ""}
          </span>
          {!p.enabled && <span className="text-amber-700">{t("ai.off")}</span>}
          {canManage && (
            <span className="ml-auto flex flex-wrap gap-1">
              <form action={moveProvider.bind(null, p.id, "up")}>
                <Button type="submit" variant="secondary" disabled={i === 0}>
                  {t("cm.up")}
                </Button>
              </form>
              <form action={moveProvider.bind(null, p.id, "down")}>
                <Button type="submit" variant="secondary" disabled={i === rows.length - 1}>
                  {t("cm.down")}
                </Button>
              </form>
              <form action={toggleProvider.bind(null, p.id)}>
                <Button type="submit" variant="secondary">
                  {p.enabled ? t("en.turnOff") : t("en.turnOn")}
                </Button>
              </form>
              <ConfirmRemove action={removeProvider.bind(null, p.id)} label={t("fm.remove")} warning={t(p.enabled ? "en.removeSureOn" : "en.removeSure")} confirm={t("en.removeYes")} />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

async function AddForm({ role, kinds }: { role: "enrich" | "verify"; kinds: string[] }) {
  const t = await getT();
  return (
    <form action={addProvider} className="flex flex-col gap-2 border-t border-slate-100 pt-3">
      <input type="hidden" name="role" value={role} />
      <div className="flex flex-wrap gap-2">
        <Select name="kind" defaultValue={kinds[0]} aria-label={t("en.type")} className="w-48">
          {kinds.map((k) => (
            <option key={k} value={k}>
              {k === "http" ? t("en.http") : KIND_NAME[k]}
            </option>
          ))}
        </Select>
        <Input name="label" placeholder={t("en.nameOpt")} maxLength={60} className="w-48" />
        <Input type="password" name="api_key" autoComplete="off" placeholder={t("ai.apiKey")} required className="w-64" />
      </div>
      <Input name="base_url" placeholder={t("en.urlHint")} maxLength={300} />
      <div>
        <Button type="submit" variant="secondary">
          {t("en.add")}
        </Button>
      </div>
    </form>
  );
}

export default async function EnrichmentSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) redirect("/app");
  const today = new Date().toISOString().slice(0, 10);
  const [{ data: settings }, { data: usage }, { data: providers }, { data: creds }] = await Promise.all([
    supabase.from("enrichment_settings").select("*").eq("organization_id", org.id).maybeSingle(),
    supabase.from("enrichment_usage").select("calls").eq("organization_id", org.id).eq("day", today).maybeSingle(),
    supabase.from("enrichment_providers").select("id, role, kind, label, base_url, enabled").eq("organization_id", org.id).order("position").order("created_at"),
    createAdminClient().from("enrichment_credentials").select("provider_id, key_hint").eq("organization_id", org.id),
  ]);
  const hints = new Map((creds ?? []).map((c) => [c.provider_id, c.key_hint]));
  const rows = providers ?? [];
  const enabled = settings?.enabled ?? false;
  const limit = settings?.daily_call_limit ?? 100;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
      <Card className="flex flex-col gap-3 text-sm">
        <p>
          {t("en.intro")}
        </p>
        <p className="text-slate-600">{t("en.sent")}</p>
        <p>
          {t("en.statusLine", { status: enabled ? t("ai.on") : t("ai.off"), calls: usage?.calls ?? 0, limit })}
        </p>
        <form action={saveEnrichmentSettings} className="flex flex-col gap-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="enabled" className="wb-check" defaultChecked={enabled} /> {t("ai.enabled")}
          </label>
          <Field label={t("en.cap")}>
            <Input type="number" name="daily_call_limit" min={1} max={5000} defaultValue={limit} required className="w-40" />
          </Field>
          <div>
            <Button type="submit">{t("cm.saveSettings")}</Button>
          </div>
        </form>
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="text-[13px] font-semibold text-slate-900">{t("en.waterfall")}</h2>
        <p className="text-sm text-slate-600">
          {t("en.waterfallText", { shape: "{ email, phone }" })}
        </p>
        <ProviderList rows={rows.filter((r) => r.role === "enrich")} hints={hints} canManage={canManage} />
        {canManage && <AddForm role="enrich" kinds={["hunter", "apollo", "http"]} />}
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="text-[13px] font-semibold text-slate-900">{t("en.consensus")}</h2>
        <p className="text-sm text-slate-600">
          {t("en.consensusText", { body: "{ email }", shape: "{ status }" })}
        </p>
        <ProviderList rows={rows.filter((r) => r.role === "verify")} hints={hints} canManage={canManage} />
        {canManage && <AddForm role="verify" kinds={["millionverifier", "http"]} />}
      </Card>
    </div>
  );
}
