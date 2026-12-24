import { healthPaused, isResendSender } from "@/lib/send/provider-policy";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { deafMailboxes } from "@/lib/mail/reply-transport";
import { failingDomains } from "@/lib/advisor/rules";
import { copyIssues } from "@/lib/copy-check";
import { requiredEmailFields } from "@/lib/merge";
import { launchCampaign } from "../../actions";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
type Missing = { contact_id: string; email: string; missing: string[]; total: number };
function Issue({ children }: { children: ReactNode }) {
  return <li className="text-amber-800">{children}</li>;
}
export default async function CampaignReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const created = (await searchParams).created === "1";
  const { id } = await params;
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  const { data: campaign } = await supabase.from("campaigns").select("id, name, status").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!campaign) notFound();
  const frame = { label: t("rv.title", { name: campaign.name }), back: { href: `/app/campaigns/${id}`, text: t("form.back") }, className: "max-w-5xl" };
  const loadFailure = <PageFrame {...frame}><Alert>{t("rv.loadFailed")}</Alert></PageFrame>;
  const [{ data: steps, error: stepsError }, { count: activeCount, error: audienceError }, { data: selected, error: assignmentError }, { data: blocked, error: blockedError }, unchecked, risky, boxes, servers, domains, policy] = await Promise.all([
    supabase.from("campaign_steps").select("id, type, name, subject, body_plain, body_html, position").eq("campaign_id", id).eq("organization_id", org.id).order("position"),
    supabase.from("campaign_contacts").select("id", { count: "exact", head: true }).eq("campaign_id", id).eq("organization_id", org.id).eq("status", "active"),
    supabase.from("campaign_mailboxes").select("mailbox_id").eq("campaign_id", id).eq("organization_id", org.id),
    supabase.rpc("campaign_blocked_enrollments", { p_campaign: id }),
    supabase.from("campaign_contacts").select("id, contacts!inner(id)", { count: "exact", head: true }).eq("campaign_id", id).eq("organization_id", org.id).eq("status", "active").is("contacts.verify_status", null),
    supabase.from("campaign_contacts").select("id, contacts!inner(id)", { count: "exact", head: true }).eq("campaign_id", id).eq("organization_id", org.id).eq("status", "active").eq("contacts.verify_status", "risky"),
    // Every mailbox, because replies to one sender may arrive in another.
    supabase.from("mailboxes").select("id, email, provider, status, reply_to, last_synced_at, mailbox_health(band)").eq("organization_id", org.id),
    supabase.from("mailbox_servers").select("mailbox_id, smtp_host, imap_host").eq("organization_id", org.id),
    supabase.from("sending_domains").select("domain, spf_status, dkim_status, dmarc_status, spf_record, last_checked_at").eq("organization_id", org.id),
    supabase.rpc("campaign_policy_issue", { p_org: org.id, p_campaign: id }),
  ]);
  if (policy.error || stepsError || audienceError || assignmentError || blockedError || !boxes.data || !servers.data || !domains.data) {
    return loadFailure;
  }
  const senderIds = (selected ?? []).map((s) => s.mailbox_id);
  const emailSteps = (steps ?? []).filter((s) => s.type === "email").map((s, i) => ({ ...s, index: i + 1 }));
  const emailStepIds = emailSteps.map((s) => s.id);
  const [sendersResult, healthResult, variantsResult] = await Promise.all([
    senderIds.length ? supabase.from("mailboxes").select("id, email, status").eq("organization_id", org.id).in("id", senderIds).order("email") : Promise.resolve({ error: null, data: [] as { id: string; email: string; status: string }[] }),
    senderIds.length ? supabase.from("mailbox_health").select("mailbox_id, band").eq("organization_id", org.id).in("mailbox_id", senderIds) : Promise.resolve({ error: null, data: [] as { mailbox_id: string; band: string }[] }),
    emailStepIds.length
      ? supabase.from("campaign_step_variants").select("id, step_id, label, subject, body_plain").eq("organization_id", org.id).eq("active", true).in("step_id", emailStepIds).order("label")
      : Promise.resolve({ error: null, data: [] as { id: string; step_id: string; label: string; subject: string; body_plain: string }[] }),
  ]);
  if (sendersResult.error || healthResult.error || variantsResult.error) {
    return loadFailure;
  }
  const { data: senders } = sendersResult;
  const { data: health } = healthResult;
  const { data: variants } = variantsResult;
  const bands = new Map((health ?? []).map((h) => [h.mailbox_id, h.band]));
  // Field names come only from the saved templates, never from the request.
  const checks = emailSteps.flatMap((s) => {
    const stepVariants = (variants ?? []).filter((v) => v.step_id === s.id);
    const label = s.name?.trim() || (s.subject ?? "").slice(0, 60) || t("cm.email");
    const a = { key: s.id, title: `${s.index}. ${label}${stepVariants.length ? `, ${t("cm.variantA")}` : ""}`, fields: requiredEmailFields(s.subject, s.body_plain, s.body_html), issues: copyIssues({ subject: s.subject, body: s.body_plain, first: s.index === 1 }) };
    return [a, ...stepVariants.map((v) => ({ key: v.id, title: `${s.index}. ${label}, ${t("cm.variant", { label: v.label })}`, fields: requiredEmailFields(v.subject, v.body_plain), issues: copyIssues({ subject: v.subject, body: v.body_plain, first: s.index === 1 }) }))];
  });
  const results = await Promise.all(
    checks.map(async (c) => {
      if (c.fields.length === 0) return { ...c, rows: [] as Missing[], error: null };
      const { data, error } = await supabase.rpc("campaign_missing_merge_fields", { p_campaign: id, p_fields: c.fields });
      return { ...c, rows: (data ?? []) as Missing[], error };
    }),
  );
  if (results.some(({ error }) => error)) return loadFailure;
  const withBlanks = results.filter((r) => r.rows.length > 0);
  const withIssues = checks.filter((c) => c.issues.length > 0);
  const blanksFound = [...new Set(checks.flatMap((c) => c.issues.flatMap((x) => (x.kind === "placeholder" ? x.found.split(", ") : []))))];
  const blockedRows = blocked ?? [];
  const blockedTotal = Number(blockedRows[0]?.total ?? 0);
  // Advice only: a count that cannot be read never stands in the way of a launch.
  if (unchecked.error || risky.error) console.error("campaign review address counts failed", unchecked.error?.code ?? risky.error?.code);
  const serverOf = new Map(servers.data.map((x) => [x.mailbox_id, x]));
  const activeSenders = boxes.data.filter((m) => m.status === "active" && senderIds.includes(m.id));
  const allPaused = activeSenders.length > 0 && activeSenders.every((m) => healthPaused(m.mailbox_health));
  const hasResend = boxes.data.some((m) => m.status === "active" && senderIds.includes(m.id) && isResendSender(m.provider, serverOf.get(m.id)?.smtp_host));
  const missingServer = activeSenders.some(m => m.provider === "smtp" && !serverOf.get(m.id)?.smtp_host?.trim());
  const deaf = deafMailboxes(boxes.data.map((m) => ({ ...m, mailbox_servers: serverOf.get(m.id) ?? null })));
  const deafSenders = boxes.data.filter((m) => m.status === "active" && senderIds.includes(m.id) && deaf.has(m.id));
  const weakDomains = failingDomains(domains.data, (senders ?? []).filter((m) => m.status === "active").map((m) => m.email));
  const advice = [
    ...deafSenders.map((m) => ({ key: m.id, text: t(emailSteps.length > 1 ? "ra.deafFollow" : "ra.deaf", { email: m.email }), href: m.provider === "smtp" ? `/app/mailboxes/inbox/${m.id}` : "/app/mailboxes/connect/smtp", cta: t("ad.replies_unseen.cta") })),
    ...weakDomains.map((d) => ({ key: d.domain, text: t("ra.domain", { domain: d.domain, records: d.records }), href: `/app/deliverability#domain-${d.domain}`, cta: t("ad.domain_auth.cta") })),
    ...(unchecked.count ? [{ key: "unchecked", text: t("ra.unchecked", { n: unchecked.count }), href: "/app/contacts?verify=unverified", cta: t("ad.bounce_rate.cta") }] : []),
    ...(risky.count ? [{ key: "risky", text: t("ra.risky", { n: risky.count }), href: "/app/contacts?verify=risky", cta: t("ra.riskyCta") }] : []),
  ];
  const setupIssues: string[] = [];
  if (emailSteps.length === 0) setupIssues.push(t("rv.needStep"));
  if (senderIds.length === 0) setupIssues.push(t("rv.needSender"));
  else if (!senders?.some((sender) => sender.status === "active")) setupIssues.push(t("rv.needActiveSender"));
  if (!activeCount) setupIssues.push(t("rv.needContacts"));
  return (
    <PageFrame {...frame}>
      {created && <Alert tone="info">{t("rv.created")}</Alert>}
      <p className="text-sm text-slate-600">{t("rv.intro")}</p>
      <a href="#launch-decision" className="self-start text-sm font-medium text-sky-700 underline lg:hidden">
        {t("rv.launchDecision")}
      </a>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <h2 className="mb-3 font-medium">{t("rv.setup")}</h2>
            <dl className="mb-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">{t("rv.emailSteps")}</dt>
                <dd className="text-lg font-medium">{emailSteps.length}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t("rv.enrollments")}</dt>
                <dd className="text-lg font-medium">{activeCount ?? 0}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t("cm.senders")}</dt>
                <dd className="text-lg font-medium">{senderIds.length}</dd>
              </div>
            </dl>
            <ul className="flex flex-col gap-1 text-sm">
              {setupIssues.map((x) => (
                <Issue key={x}>{x}</Issue>
              ))}
              {(senders ?? []).map((m) => {
                const band = bands.get(m.id) ?? "healthy";
                const problem = m.status !== "active" ? t("rv.notActive", { status: tLabel(t, "st", m.status) }) : band === "paused" ? t("rv.bandPaused") : band === "throttled" ? t("rv.bandThrottled") : null;
                return problem ? (
                  <Issue key={m.id}>
                    {m.email} {problem}
                  </Issue>
                ) : (
                  <li key={m.id} className="text-slate-600">
                    {t("rv.healthLine", { email: m.email, status: tLabel(t, "st", m.status), band: tLabel(t, "hb", band) })}
                  </li>
                );
              })}
            </ul>
          </Card>
          {advice.length > 0 && (
            <Card>
              <h2 className="mb-1 font-medium">{t("ra.title")}</h2>
              <p className="mb-3 text-sm text-slate-600">{t("ra.intro")}</p>
              <ul className="flex flex-col gap-3 text-sm">
                {advice.map((a) => (
                  <li key={a.key} className="break-words text-amber-800">
                    {a.text} <Link href={a.href} prefetch={false} className="font-medium text-sky-700 underline">{a.cta}</Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {emailSteps.length > 0 && (
            <Card>
              <h2 className="mb-3 font-medium">{t("cc.title")}</h2>
              {withIssues.length === 0 ? (
                <p className="text-sm text-slate-600">{t("cc.fine")}</p>
              ) : (
                <div className="flex flex-col gap-4">
                  {withIssues.map((c) => (
                    <div key={c.key}>
                      <h3 className="mb-1 text-sm font-medium break-words">{c.title}</h3>
                      <ul className="flex flex-col gap-1 text-sm break-words">
                        {c.issues.map((x) => (
                          <Issue key={x.kind}>
                            {x.kind === "figures" ? t("cc.figures", { found: x.found }) : x.kind === "code" ? t("cc.code", { found: x.found, example: "{{first_name|there}}" }) : x.kind === "placeholder" ? t("cc.placeholder", { found: x.found }) : x.kind === "phrases" ? t("cc.phrases", { found: x.found }) : x.kind === "links" ? t("cc.links", { n: x.n }) : t("cc.shouting")}
                          </Issue>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <Link href={`/app/campaigns/${id}#campaign-steps`} className="text-sm text-sky-700">{t("cc.edit")}</Link>
                </div>
              )}
            </Card>
          )}
          <Card>
            <h2 className="mb-3 font-medium">{t("rv.merge")}</h2>
            {withBlanks.length === 0 ? (
              <p className="text-sm text-slate-600">{t("rv.noBlank")}</p>
            ) : (
              <div className="flex flex-col gap-4">
                {withBlanks.map((r) => (
                  <div key={r.key}>
                    <h3 className="mb-1 text-sm font-medium">{r.title}</h3>
                    <p className="mb-1 text-sm text-slate-600">
                      {t("rv.blankRows", { n: Number(r.rows[0].total), example: "{{first_name|there}}" })}
                    </p>
                    <ul className="flex flex-col gap-0.5 text-sm">
                      {r.rows.map((c) => (
                        <li key={c.contact_id}>
                          <Link href={`/app/contacts/${c.contact_id}`} className="break-all text-sky-700">
                            {c.email}
                          </Link>{" "}
                          <span className="text-slate-500">{t("rv.missing", { fields: c.missing.join(", ") })}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 font-medium">{t("rv.blockedTitle")}</h2>
            {blockedTotal === 0 ? (
              <p className="text-sm text-slate-600">{t("rv.noBlocked")}</p>
            ) : (
              <>
                <p className="mb-1 text-sm text-slate-600">{t("rv.blocked", { n: blockedTotal })}</p>
                <ul className="flex flex-col gap-0.5 text-sm">
                  {blockedRows.map((c) => (
                    <li key={c.contact_id}>
                      <Link href={`/app/contacts/${c.contact_id}`} className="break-all text-sky-700">
                        {c.email}
                      </Link>{" "}
                      <span className="text-slate-500">{c.reason === "permission_required" ? t("pc.required") : c.reason === "country_excluded" ? t("pc.excluded") : c.reason === "permission_withdrawn" ? t("pc.withdraw") : c.reason === "workspace_paused" ? t("pc.paused") : c.reason}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
        <Card className="space-y-3 border-sky-200 bg-sky-50/60 lg:sticky lg:top-6">
          <h2 id="launch-decision" tabIndex={-1} className="scroll-mt-4 font-semibold">{t("rv.launchDecision")}</h2>
          <p className="text-sm text-slate-700">{t("ub.status")}: {tLabel(t, "st", campaign.status)}</p>
          {policy.data && <Link className="block text-sm text-amber-800 underline" href={policy.data === "workspace_paused" ? "/app/settings/security" : "/app/deliverability"}>{t(policy.data === "workspace_paused" ? "pc.paused" : "pc.dns")}</Link>}
          {allPaused && <a className="block text-sm text-amber-800 underline" href="/app/deliverability">{t("rv.healthPaused")}</a>}
          {missingServer && <p className="text-sm text-amber-800">{t("cp.sender.check_settings")}</p>}
          {hasResend && <p className="text-sm text-amber-800">{t("rv.resendBlocked")}</p>}
          {canWrite && campaign.status !== "active" && (
            <form action={launchCampaign.bind(null, id)}>
              {/* The database refuses these two anyway; the button says so before the click. */}
              <Button type="submit" className="w-full" disabled={!!policy.data || allPaused || missingServer || hasResend || emailSteps.length === 0 || blanksFound.length > 0 || !senders?.some((sender) => sender.status === "active")}>
                {campaign.status === "paused" ? t("cm.resume") : t("cm.launch")}
              </Button>
            </form>
          )}
          {canWrite && campaign.status !== "active" && blanksFound.length > 0 && <p className="text-[12px] text-amber-800">{t("rv.blanksBlock", { found: blanksFound.slice(0, 5).join(", ") })}</p>}
          {canWrite && campaign.status !== "active" && !activeCount && emailSteps.length > 0 && blanksFound.length === 0 && senders?.some((sender) => sender.status === "active") && <p className="text-[12px] text-slate-600">{t("rv.launchEmpty")}</p>}
          <Link href={`/app/campaigns/${id}`} className="inline-block text-sm text-sky-700">
            {t("rv.backCampaign")}
          </Link>
        </Card>
      </div>
    </PageFrame>
  );
}
