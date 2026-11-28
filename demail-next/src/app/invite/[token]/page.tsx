import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { setOrgCookie } from "@/lib/org";
import { Alert, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getT } from "@/lib/i18n/server";

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const t = await getT();
  const failedMsg = t("iv.failed");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);

  async function accept() {
    "use server";
    const client = await createClient();
    const { data, error: rpcError } = await client.rpc("accept_invitation", { token });
    if (rpcError || !data) redirect(`/invite/${encodeURIComponent(token)}?error=` + encodeURIComponent(failedMsg));
    await setOrgCookie(data);
    redirect("/app");
  }

  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <Card className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t("iv.join")}</h1>
        <p className="text-sm text-slate-600">{t("iv.signed", { email: auth.user.email ?? "" })}</p>
        {error && <Alert>{error}</Alert>}
        <form action={accept}>
          <Button type="submit">{t("iv.accept")}</Button>
        </form>
      </Card>
    </main>
  );
}
