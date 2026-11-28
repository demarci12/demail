import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { setOrgCookie } from "@/lib/org";
import { cleanText, displayName } from "@/lib/input";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";
export const dynamic = "force-dynamic";
const TOKEN_RE = /^[0-9a-f]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function Invalid() {
  const t = await getT();
  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <Card className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t("ai2.joinAgency")}</h1>
        <Alert>{t("ai2.invalid")}</Alert>
      </Card>
    </main>
  );
}
export default async function AgencyInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const t = await getT();
  const ACCEPT_FAILED = t("ai2.failed");
  const managedNow = t("ai2.managedNow");
  if (!TOKEN_RE.test(token)) return <Invalid />;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?next=${encodeURIComponent(`/agency-invite/${token}`)}`);
  const { data: preview } = await supabase.rpc("agency_attach_preview", { p_token: token });
  const invite = preview?.[0];
  if (!invite) return <Invalid />;
  const agencyName = displayName(invite.agency_name, t("ag.anAgency"));
  const { data: workspaces } = await supabase.rpc("my_workspaces");
  const eligible = (workspaces ?? []).filter((w) => w.role === "owner" && !w.via_agency && !w.is_agency && !w.agency_id);
  async function accept(formData: FormData) {
    "use server";
    const org = String(formData.get("org") ?? "");
    const back = `/agency-invite/${token}?error=${encodeURIComponent(ACCEPT_FAILED)}`;
    if (!TOKEN_RE.test(token) || !UUID_RE.test(org)) redirect(back);
    const client = await createClient();
    const { data, error: rpcError } = await client.rpc("accept_agency_attach", { p_token: token, p_org: org });
    if (rpcError || !data) redirect(back);
    await setOrgCookie(org);
    revalidatePath("/app", "layout");
    redirect(`/app/agency?msg=${encodeURIComponent(managedNow)}`);
  }
  return (
    <main className="mx-auto mt-24 max-w-md px-4">
      <Card className="flex flex-col gap-4 text-sm">
        <h1 className="text-xl font-semibold">{t("ai2.join", { name: agencyName })}</h1>
        <p>{t("ai2.text", { name: agencyName })}</p>
        {error && <Alert>{ACCEPT_FAILED}</Alert>}
        {eligible.length === 0 ? (
          <p className="text-slate-600">
            {t("ai2.noWorkspace", { email: auth.user.email ?? "" })}
          </p>
        ) : (
          <form action={accept} className="flex flex-col gap-3">
            <Field label={t("ag.workspace")}>
              <Select name="org" required defaultValue={eligible[0].id}>
                {eligible.map((w) => (
                  <option key={w.id} value={w.id}>
                    {cleanText(w.name, 100) || t("ag.workspace")}
                  </option>
                ))}
              </Select>
            </Field>
            <div>
              <Button type="submit">{t("iv.accept")}</Button>
            </div>
          </form>
        )}
      </Card>
    </main>
  );
}
