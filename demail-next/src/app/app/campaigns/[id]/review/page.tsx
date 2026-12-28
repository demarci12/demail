import { campaignDispatch } from "@/lib/send/dispatch";
import { audienceReview } from "@/lib/campaign-audience";
import { reviewCopy, reviewFields, reviewMergeFields } from "@/lib/campaign-copy-review";
import { campaignSenderAvailable, healthBand, healthPaused, isResendSender } from "@/lib/send/provider-policy";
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
import { tLabel, type MessageKey } from "@/lib/i18n";
const reasons = new Map<string, MessageKey>([
  ["permission_required", "pc.required"], ["country_excluded", "pc.excluded"],
  ["permission_withdrawn", "pc.withdraw"], ["workspace_paused", "pc.paused"],
  ["unsubscribed", "contacts.unsubscribed"], ["invalid address", "rv.invalidAddress"],
  ["suppressed", "rv.suppressed"],
]);
function Issue({ children }: { children: ReactNode }) {
  return <li className="text-amber-800">{children}</li>;
}
export default async function CampaignReviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string; skipped?: string }> }) {
  const { created, skipped } = await searchParams;
  const { id } = await params;
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  const { data: campaign } = await supabase.from("campaigns").select("id, name, status").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!campaign) notFound();
  const frame = { label: t("rv.title", { name: campaign.name }), back: { href: `/app/campaigns/${id}`, text: t("form.back") }, className: "max-w-5xl" };
  const loadFailure = <PageFrame {...frame}><Alert>{t("rv.loadFailed")}</Alert></PageFrame>;
  const [dispatch, stepRead, { count: activeCount, error: audienceError }, assignmentRead, { data: blocked, error: blockedError }, unchecked, risky, boxes, servers, domains, policy] = await Promise.all([
    campaignDispatch(),
    supabase.from("campaign_steps").select(reviewFields, { count: "exact" }).eq("type", "email").eq("campaign_id", id).eq("organization_id", org.id).order("position"),
    supabase.from("campaign_contacts").select("id", { count: "exact", head: true }).eq("campaign_id", id).eq("organization_id", org.id).eq("status", "active"),
    supabase.from("campaign_mailboxes").select("mailbox_id", { count: "exact" }).eq("campaign_id", id).eq("organization_id", org.id),
    supabase.rpc("campaign_blocked_enrollments", { p_campaign: id }),
    supabase.from("campaign_contacts").select("id, contacts!inner(id)", { count: "exact", head: true }).eq("campaign_id", id).eq("organization_id", org.id).eq("status", "active").is("contacts.verify_status", null),
    supabase.from("campaign_contacts").select("id, contacts!inner(id)", { count: "exact", head: true }).eq("campaign_id", id).eq("organization_id", org.id).eq("status", "active").eq("contacts.verify_status", "risky"),
    // Every mailbox, because replies to one sender may arrive in another.
    supabase.from("mailboxes").select("id, email, provider, status, reply_to, last_synced_at, mailbox_health(band)", { count: "exact" }).eq("organization_id", org.id),
    supabase.from("mailbox_servers").select("mailbox_id, smtp_host, imap_host", { count: "exact" }).eq("organization_id", org.id),
    supabase.from("sending_domains").select("domain, spf_status, dkim_status, dmarc_status, spf_record, last_checked_at", { count: "exact" }).eq("organization_id", org.id),
    supabase.rpc("campaign_policy_issue", { p_org: org.id, p_campaign: id }),
  ]);
  const steps = reviewCopy(stepRead);
  if (!steps || policy.error || audienceError || activeCount === null || blockedError || !blocked ||
      !assignmentRead.data || assignmentRead.count !== assignmentRead.data.length ||
      !boxes.data || boxes.count !== boxes.data.length || !servers.data || servers.count !== servers.data.length ||
      !domains.data || domains.count !== domains.data.length) return loadFailure;
  const audience = audienceReview(activeCount, blocked);
  if (!audience) return loadFailure;
  const { rows: blockedRows, blocked: blockedTotal } = audience;
  const senderIds = assignmentRead.data.map(s => s.mailbox_id);
  const assigned = new Set(senderIds);
  const senders = boxes.data.filter(m => assigned.has(m.id)).sort((a, b) => a.email.localeCompare(b.email));
  if (senders.length !== senderIds.length) return loadFailure;
  const emailSteps = steps.map((s, i) => ({ ...s, index: i + 1 }));
  // Field names come only from the saved templates, never from the request.
  const checks = emailSteps.flatMap((s) => {
    const stepVariants = s.variants;
    const label = s.name?.trim() || (s.subject ?? "").slice(0, 60) || t("cm.email");
    const a = { key: s.id, title: `${s.index}. ${label}${stepVariants.length ? `, ${t("cm.variantA")}` : ""}`, fields: requiredEmailFields(s.subject, s.body_plain, s.body_html), issues: copyIssues({ subject: s.subject, body: s.body_plain, first: s.index === 1 }) };
    return [a, ...stepVariants.map((v) => ({ key: v.id, title: `${s.index}. ${label}, ${t("cm.variant", { label: v.label })}`, fields: requiredEmailFields(v.subject, v.body_plain), issues: copyIssues({ subject: v.subject, body: v.body_plain, first: s.index === 1 }) }))];
  });
  const results = await reviewMergeFields(checks, async fields => {
    const { data, error } = await supabase.rpc("campaign_missing_merge_fields", { p_campaign: id, p_fields: fields });
    return error ? null : data;
  });
  if (!results || results.some(({ rows }) => rows.length && (!Number.isSafeInteger(rows[0].total) || rows[0].total < rows.length))) return loadFailure;
  const withBlanks = results.filter((r) => r.rows.length > 0);
  const withIssues = checks.filter((c) => c.issues.length > 0);
  const blanksFound = [...new Set(checks.flatMap((c) => c.issues.flatMap((x) => (x.kind === "placeholder" ? x.found.split(", ") : []))))];
  // Advice only: a count that cannot be read never stands in the way of a launch.
  if (unchecked.error || risky.error) console.error("campaign review address counts failed", unchecked.error?.code ?? risky.error?.code);
  const serverOf = new Map(servers.data.map((x) => [x.mailbox_id, x]));
  const activeSenders = senders.filter(m => m.status === "active");
  const allPaused = activeSenders.length > 0 && activeSenders.every((m) => healthPaused(m.mailbox_health));
  const hasResend = activeSenders.some(m => isResendSender(m.provider, serverOf.get(m.id)?.smtp_host));
  const missingServer = activeSenders.some(m => m.provider === "smtp" && !serverOf.get(m.id)?.smtp_host?.trim());
  const needsSender = !activeSenders.length || hasResend || missingServer || allPaused;
  const hasCandidate = boxes.data.some(m => campaignSenderAvailable({ ...m, mailbox_servers: serverOf.get(m.id) ?? null }));
  const editable = campaign.status === "draft" || campaign.status === "paused";
  const deaf = deafMailboxes(boxes.data.map((m) => ({ ...m, mailbox_servers: serverOf.get(m.id) ?? null })));
  const deafSenders = activeSenders.filter(m => deaf.has(m.id));
  const weakDomains = failingDomains(domains.data, activeSenders.map(m => m.email));
  const advice = [
    ...deafSenders.map((m) => ({ key: m.id, text: t(emailSteps.length > 1 ? "ra.deafFollow" : "ra.deaf", { email: m.email }), href: m.provider === "smtp" ? `/app/mailboxes/inbox/${m.id}` : "/app/mailboxes/connect/smtp", cta: t("ad.replies_unseen.cta") })),
    ...weakDomains.map((d) => ({ key: d.domain, text: t("ra.domain", { domain: d.domain, records: d.records }), href: `/app/deliverability#domain-${d.domain}`, cta: t("ad.domain_auth.cta") })),
    ...(unchecked.count ? [{ key: "unchecked", text: t("ra.unchecked", { n: unchecked.count }), href: "/app/contacts?verify=unverified", cta: t("ad.bounce_rate.cta") }] : []),
    ...(risky.count ? [{ key: "risky", text: t("ra.risky", { n: risky.count }), href: "/app/contacts?verify=risky", cta: t("ra.riskyCta") }] : []),
  ];
  const setupIssues: string[] = [];
  if (emailSteps.length === 0) setupIssues.push(t("rv.needStep"));
  if (senderIds.length === 0) setupIssues.push(t("rv.needSender"));
  else if (activeSenders.length === 0) setupIssues.push(t("rv.needActiveSender"));
  if (!activeCount) setupIssues.push(t("rv.needContacts"));
  if (audience.state === "all_blocked") setupIssues.push(t("rv.allBlocked"));
  return (
    <PageFrame {...frame}>
      {created === "1" && (skipped === "1"
        ? <Alert>{t("rv.skipped")}</Alert>
        : <Alert tone="info">{t("rv.created")}</Alert>)}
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
                <dd className="text-lg font-medium">{activeCount}</dd>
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
              {senders.map((m) => {
                const band = healthBand(m.mailbox_health) ?? "healthy";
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
            <h2 id="blocked-contacts" tabIndex={-1} className="mb-3 scroll-mt-4 font-medium">{t("rv.blockedTitle")}</h2>
            {blockedTotal === 0 ? (
              <p className="text-sm text-slate-600">{t("rv.noBlocked")}</p>
            ) : (
              <>
                <p className="mb-1 text-sm text-slate-600">{t("rv.blocked", { n: blockedTotal })}</p>
                {blockedRows.length < blockedTotal && <p className="mb-2 text-sm text-slate-600">{t("rv.examples", { shown: blockedRows.length, total: blockedTotal })}</p>}
                <ul className="flex flex-col gap-0.5 text-sm">
                  {blockedRows.map((c) => (
                    <li key={c.contact_id}>
                      <Link href={`/app/contacts/${c.contact_id}`} className="break-all text-sky-700">
                        {c.email}
                      </Link>{" "}
                      <span className="text-slate-500">{t(reasons.get(c.reason) ?? "rv.otherBlock")}</span>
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
          {activeCount > 0 && <p className="text-sm text-slate-700">{t("rv.eligible", { n: audience.eligible, total: activeCount })}</p>}
          {blockedTotal > 0 && <a className="block text-sm text-amber-800 underline" href="#blocked-contacts">
            {audience.state === "all_blocked" ? t("rv.allBlocked") : t("rv.reviewBlocked", { n: blockedTotal })}
          </a>}
          {dispatch !== "open" && <Alert>{t(dispatch === "held" ? "rv.held" : "rv.unavailable")}</Alert>}
          {policy.data && <Link className="block text-sm text-amber-800 underline" href={policy.data === "workspace_paused" ? "/app/settings/security" : "/app/deliverability"}>{t(policy.data === "workspace_paused" ? "pc.paused" : "pc.dns")}</Link>}
          {allPaused && <a className="block text-sm text-amber-800 underline" href="/app/deliverability">{t("rv.healthPaused")}</a>}
          {missingServer && <p className="text-sm text-amber-800">{t("cp.sender.check_settings")}</p>}
          {hasResend && <p className="text-sm text-amber-800">{t("rv.resendBlocked")}</p>}
          {editable && needsSender && <Link className="block text-sm font-medium text-sky-700 underline"
            href={hasCandidate ? `/app/campaigns/${id}#campaign-senders` : "/app/mailboxes"}>
            {t(hasCandidate ? "cp.sender.review_assignments" : "cp.sender.no_active_sender")}
          </Link>}
          {canWrite && editable && (
            <form action={launchCampaign.bind(null, id)}>
              {/* The database refuses these two anyway; the button says so before the click. */}
              <Button type="submit" className="w-full" disabled={dispatch !== "open" || !!policy.data || needsSender || emailSteps.length === 0 || blanksFound.length > 0}>
                {campaign.status === "paused" ? t("cm.resume") : t("cm.launch")}
              </Button>
            </form>
          )}
          {canWrite && editable && blanksFound.length > 0 && <p className="text-[12px] text-amber-800">{t("rv.blanksBlock", { found: blanksFound.slice(0, 5).join(", ") })}</p>}
          {dispatch === "open" && canWrite && editable && !activeCount && emailSteps.length > 0 && blanksFound.length === 0 && !needsSender && !policy.data && <p className="text-[12px] text-slate-600">{t("rv.launchEmpty")}</p>}
          <Link href={`/app/campaigns/${id}`} className="inline-block text-sm text-sky-700">
            {t("rv.backCampaign")}
          </Link>
        </Card>
      </div>
    </PageFrame>
  );
}
