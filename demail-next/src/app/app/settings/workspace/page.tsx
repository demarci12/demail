import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { Alert, Card, SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { leaveWorkspace, renameWorkspace } from "./actions";

const ERR = {
  badName: "ws2.err.badName", notAllowed: "ws2.err.notAllowed", saveFailed: "ws2.err.saveFailed", confirm: "ws2.err.confirm", lastOwner: "ws2.err.lastOwner",
} as const;

export default async function WorkspaceSettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const [{ org, role, canManage }, t] = await Promise.all([getOrgContext(), getT()]);
  const roleLabel = { owner: t("ws2.role_owner"), admin: t("ws2.role_admin"), member: t("ws2.role_member"), viewer: t("ws2.role_viewer") }[role];
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {sp.msg === "renamed" && <Alert tone="info">{t("ws2.renamed")}</Alert>}
      {sp.error && sp.error in ERR && <Alert>{t(ERR[sp.error as keyof typeof ERR])}</Alert>}
      <Card className="flex flex-col gap-3">
        <SectionLabel>{t("ws2.name")}</SectionLabel>
        {canManage && !org.via_agency ? (
          <form action={renameWorkspace} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1"><Field label={t("ws2.nameLabel")}><Input name="name" defaultValue={org.name} required maxLength={64} /></Field></div>
            <Button type="submit">{t("ws2.rename")}</Button>
          </form>
        ) : (
          <p className="text-[12.5px] text-slate-700">{org.name}</p>
        )}
        <p className="text-[12px] text-slate-500">{t("ws2.yourRole", { role: roleLabel })}{canManage ? "" : ` ${t("ws2.adminsOnly")}`}</p>
      </Card>
      {!org.via_agency && (
        <Card className="flex flex-col gap-3 border-rose-200">
          <SectionLabel>{t("ws2.leave")}</SectionLabel>
          <p className="text-[12.5px] text-slate-600">{t(role === "owner" ? "ws2.leaveOwner" : "ws2.leaveHelp")}</p>
          <form action={leaveWorkspace} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1"><Field label={t("ws2.leaveConfirm", { name: org.name })}><Input name="confirm" required autoComplete="off" /></Field></div>
            <Button type="submit" variant="danger">{t("ws2.leaveButton")}</Button>
          </form>
        </Card>
      )}
    </div>
  );
}
