"use client";
import { Brief } from "./brief";
import { useEffect, useMemo, useRef, useState, useTransition, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Clock, FileText, Inbox, Loader2, MailPlus, Plus, Rocket, Sparkles, Trash2, Users } from "lucide-react";
import { useT } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n";
import { MERGE_FIELDS } from "@/lib/merge";
import type { CampaignTemplate, TemplateEmail } from "@/lib/campaign-templates";
import { Alert } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { previewGuidedAudience, createGuidedCampaign, writeGuidedSequence } from "../actions";
import { placeholders } from "@/lib/copy-check";
import type { PickableTemplate } from "../template-picker";

type Mailbox = { id: string; email: string; name: string | null; active: boolean; paused: boolean };
type Option = { id: string; name: string };
type Props = { error: string | null; customFields: string[]; canManage: boolean; templates: CampaignTemplate[]; mailboxes: Mailbox[]; labels: Option[]; segments: Option[]; contactCount: number; initialAudience?: string | null; ai: "ready" | "setup"; saved: PickableTemplate[] };
const STEPS = ["goal", "sender", "audience", "emails", "review"] as const;
const ICONS = [FileText, Inbox, Users, MailPlus, Rocket];
const textarea = "min-h-40 w-full rounded-md border border-slate-200 bg-white p-3 text-[13px] shadow-xs focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none";

export function GuidedWizard({ error, canManage, templates, mailboxes, labels, segments, contactCount, initialAudience, ai, customFields, saved }: Props) {
  const t = useT();
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [problem, setProblem] = useState<string | null>(null);
  const [template, setTemplate] = useState<CampaignTemplate["id"]>("meeting");
  const [name, setName] = useState("");
  const [senders, setSenders] = useState<string[]>(() => mailboxes.filter((m) => m.active).slice(0, 1).map((m) => m.id));
  const [audience, setAudience] = useState(initialAudience ?? "");
  const [selection, setSelection] = useState<Awaited<ReturnType<typeof previewGuidedAudience>> | null>(null);
  const [checking, check] = useTransition();
  const request = useRef(0);
  function refreshAudience() {
    const current = ++request.current;
    setSelection(null);
    check(async () => {
      try {
        const result = await previewGuidedAudience(audience);
        if (current === request.current) setSelection(result);
      } catch {
        if (current === request.current) setSelection({ status: "unavailable" });
      }
    });
  }
  const [emails, setEmails] = useState<TemplateEmail[]>(() => templates[0].emails);
  const focus = useRef<{ i: number; field: "subject" | "body"; el: HTMLInputElement | HTMLTextAreaElement } | null>(null);
  const submitting = useRef(false);
  const stepper = useRef<HTMLOListElement>(null);
  const dirty = step > 0 || name !== "";

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { if (!submitting.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Keeps the current step visible when the step bar overflows on a phone.
  useEffect(() => {
    stepper.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [step]);

  function pickTemplate(id: CampaignTemplate["id"]) {
    setTemplate(id);
    setEmails(templates.find((x) => x.id === id)!.emails);
    if (!name) setName(t(`gd.tpl.${id}` as MessageKey));
  }
  const audienceLabel = useMemo(() => {
    if (audience === "all") return t("gd.aud.all", { n: contactCount });
    const [kind, id] = audience.split(":");
    const list = kind === "label" ? labels : segments;
    const found = list.find((o) => o.id === id);
    return found ? `${t(kind === "label" ? "gd.aud.label" : "gd.aud.segment")}: ${found.name}` : "";
  }, [audience, contactCount, labels, segments, t]);

  // Says why the current step cannot be left yet, or null when it can.
  function blocker(i: number): string | null {
    if (i === 0 && !name.trim()) return t("gd.need.name");
    if (i === 1 && senders.length === 0) return t(mailboxes.some((m) => m.active) ? "gd.need.sender" : mailboxes.some(m => m.paused) ? "cp.sender.health_paused" : "gd.need.mailbox");
    if (i === 2 && !audience) return t(contactCount > 0 || labels.length || segments.length ? "gd.need.audience" : "gd.need.contacts");
    if (i === 3) {
      const bad = emails.findIndex((e) => !e.subject.trim() || !e.body.trim());
      if (bad >= 0) return t("gd.need.email", { n: bad + 1 });
      const blanks = placeholders(...emails.flatMap((e) => [e.subject, e.body]));
      if (blanks.length) return t("gd.need.placeholders", { found: blanks.slice(0, 3).join(", ") });
    }
    return null;
  }
  function go(to: number) {
    if (to > step) {
      for (let i = step; i < to; i++) {
        const why = blocker(i);
        if (why) { setStep(i); setProblem(why); return; }
      }
    }
    setProblem(null);
    if (to === STEPS.length - 1) refreshAudience();
    setDir(to > step ? "next" : "prev");
    setStep(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function edit(i: number, patch: Partial<TemplateEmail>) {
    setEmails((all) => all.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  }
  function insertField(field: string) {
    const f = focus.current;
    if (!f) return;
    const { el } = f;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const value = el.value.slice(0, start) + `{{${field}}}` + el.value.slice(end);
    edit(f.i, f.field === "subject" ? { subject: value } : { body: value });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + field.length + 4, start + field.length + 4); });
  }

  const key = STEPS[step];
  // Only the review step (never server-rendered) reads the browser timezone, so hydration stays stable.
  const timezone = key === "review" ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" : "UTC";
  return (
    <form action={async form => {
      const message = await createGuidedCampaign(form);
      submitting.current = false;
      setProblem(message);
      setSelection(null);
    }} onSubmit={(e) => {
      if (step < STEPS.length - 1) { e.preventDefault(); go(step + 1); return; }
      if (selection?.status !== "ready" || checking || submitting.current) { e.preventDefault(); return; }
      submitting.current = true;
    }} className="flex flex-col">
      <input type="hidden" name="name" value={name} />
      <input type="hidden" name="timezone" value={timezone} />
      <input type="hidden" name="audience" value={audience} />
      {selection?.status === "ready" && <input type="hidden" name="audience_fingerprint" value={selection.fingerprint} />}
      <input type="hidden" name="emails" value={JSON.stringify(emails)} />
      {senders.map((id) => <input key={id} type="hidden" name="mailbox" value={id} />)}

      <ol ref={stepper} className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/60 px-4 sm:px-6 lg:px-8">
        {STEPS.map((s, i) => {
          const Icon = ICONS[i];
          const done = i < step;
          return (
            <li key={s} className="shrink-0">
              <button type="button" onClick={() => go(i)} aria-current={i === step ? "step" : undefined}
                className={`relative inline-flex h-11 items-center gap-2 px-2.5 text-[12.5px] ${i === step ? "font-medium text-slate-900" : done ? "text-slate-700 hover:text-slate-900" : "text-slate-500 hover:text-slate-600"}`}>
                <span className={`grid size-5 place-items-center rounded-full text-[10px] ${done ? "bg-emerald-500 text-white" : i === step ? "bg-accent text-on-accent" : "bg-slate-200 text-slate-600"}`}>
                  {done ? <Check aria-hidden="true" className="size-3" /> : i + 1}
                </span>
                <Icon aria-hidden="true" className="size-3.5" />
                {t(`gd.step.${s}` as MessageKey)}
                {i === step && <span aria-hidden="true" className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-sky-600" />}
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 sm:px-6">
        {error && <Alert>{error}</Alert>}
        <div key={key} className={dir === "next" ? "wb-slide-next" : "wb-slide-prev"}>
          <h2 className="text-lg font-semibold text-slate-900">{t(`gd.${key}.title` as MessageKey)}</h2>
          <p className="mt-1 mb-5 text-[13px] text-slate-500">{t(`gd.${key}.text` as MessageKey)}</p>

          {key === "goal" && (
            <div className="flex flex-col gap-5">
              <div className="grid gap-3 sm:grid-cols-2">
                {templates.map((tp) => (
                  <button key={tp.id} type="button" onClick={() => pickTemplate(tp.id)} aria-pressed={template === tp.id}
                    className={`flex flex-col gap-1 rounded-lg border p-4 text-left transition ${template === tp.id ? "border-sky-400 bg-sky-50/60 ring-2 ring-sky-100" : "border-slate-200 bg-white hover:border-slate-300"}`}>
                    <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-slate-900">
                      {t(`gd.tpl.${tp.id}` as MessageKey)}
                      {template === tp.id && <Check aria-hidden="true" className="size-4 text-sky-600" />}
                    </span>
                    <span className="text-[12px] text-slate-500">{t(`gd.tpl.${tp.id}.text` as MessageKey)}</span>
                    <span className="mt-1 font-mono text-[11px] text-slate-500">{t(tp.emails.length === 1 ? "gd.emails1" : "gd.emailsN", { n: tp.emails.length })}</span>
                  </button>
                ))}
              </div>
              <Field label={t("gd.name")}>
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder={t("gd.namePlaceholder")} />
              </Field>
            </div>
          )}

          {key === "sender" && (
            mailboxes.length === 0 ? (
              <Empty icon={Inbox} text={t(canManage ? "gd.noMailbox" : "gd.noMailboxMember")}
                action={canManage ? <Link href="/app/mailboxes" className={buttonClass("primary")}>{t("home.mailbox.cta")}</Link> : null} />
            ) : (
              <ul className="flex flex-col gap-2">
                {mailboxes.map((m) => (
                  <li key={m.id}>
                    <label className={`flex items-center gap-3 rounded-lg border bg-white p-3 ${m.active ? "cursor-pointer border-slate-200 hover:border-slate-300" : "border-slate-100 opacity-60"}`}>
                      <input type="checkbox" className="wb-check" disabled={!m.active} checked={senders.includes(m.id)}
                        onChange={(e) => setSenders((s) => (e.target.checked ? [...s, m.id] : s.filter((x) => x !== m.id)))} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-slate-900">{m.email}</span>
                        <span className="block truncate text-[12px] text-slate-500">{m.active ? (m.name || t("gd.noName")) : t(m.paused ? "hb.paused" : "gd.notActive")}</span>
                      </span>
                    </label>
                  </li>
                ))}
                {mailboxes.some(m => m.paused) && <li><Link href="/app/deliverability" className="text-sm text-amber-800 underline">{t("cp.sender.health_paused")}</Link></li>}
                <li className="text-[12px] text-slate-500">{t("gd.senderHint")}</li>
              </ul>
            )
          )}

          {key === "audience" && (
            contactCount === 0 && labels.length === 0 && segments.length === 0 ? (
              <Empty icon={Users} text={t("gd.noContacts")}
                action={<><Link href="/app/contacts/import" className={buttonClass("primary")}>{t("home.contacts.cta")}</Link><Link href="/app/leads" className={buttonClass("secondary")}>{t("nav.leads")}</Link></>} />
            ) : (
              <div className="flex flex-col gap-2">
                <Choice checked={audience === "all"} disabled={contactCount === 0} onPick={() => setAudience("all")} title={t("gd.aud.all", { n: contactCount })} text={t("gd.aud.allText")} />
                {labels.map((l) => (
                  <Choice key={l.id} checked={audience === `label:${l.id}`} onPick={() => setAudience(`label:${l.id}`)} title={`${t("gd.aud.label")}: ${l.name}`} />
                ))}
                {segments.map((s) => (
                  <Choice key={s.id} checked={audience === `segment:${s.id}`} onPick={() => setAudience(`segment:${s.id}`)} title={`${t("gd.aud.segment")}: ${s.name}`} />
                ))}
                <p className="text-[12px] text-slate-500">{t("gd.audHint")}</p>
              </div>
            )
          )}

          {key === "emails" && (
            <div className="flex flex-col gap-3">
              <Brief emails={emails} onApply={filled => { focus.current = null; setEmails(filled); setProblem(null); }} />
              <AiWriter ai={ai} canManage={canManage} waits={emails.map((e, i) => (i === 0 ? 0 : e.waitDays))}
                onWritten={(drafts) => setEmails((all) => all.map((e, i) => ({ ...e, ...drafts[i] })))} />
              <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white/95 px-3 py-2 text-[12px] backdrop-blur md:top-14">
                <span className="text-slate-500">{t("cp.insert")}</span>
                {[...MERGE_FIELDS, ...customFields].map((f) => (
                  <button key={f} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insertField(f)}
                    className="max-w-48 truncate rounded-full border border-slate-200 px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-sky-300 hover:bg-sky-50">{f}</button>
                ))}
              </div>
              {emails.map((e, i) => (
                <div key={i} className="flex flex-col gap-2">
                  {i > 0 && (
                    <div className="flex items-center gap-2 pl-4 text-[12px] text-slate-500">
                      <Clock aria-hidden="true" className="size-3.5" />
                      {t("gd.waitBefore")}
                      <Input type="number" min={1} max={60} value={e.waitDays} onChange={(ev) => edit(i, { waitDays: Math.max(1, Math.min(60, Number(ev.target.value) || 1)) })} className="w-16! text-center" />
                      {t("gd.days")}
                    </div>
                  )}
                  <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                        <span className="grid size-5 place-items-center rounded-full bg-sky-50 font-mono text-sky-700">{i + 1}</span>
                        {t(i === 0 ? "gd.firstEmail" : "gd.followUp")}
                      </span>
                      {saved.length > 0 && (
                        <select value="" aria-label={t("tp.startFrom")} className="ml-auto h-7 max-w-44 rounded-md border border-slate-200 bg-white px-1.5 text-[12px] text-slate-600"
                          onChange={(ev) => { const tpl = saved.find((x) => x.id === ev.target.value); if (tpl) edit(i, { subject: tpl.subject, body: tpl.body }); }}>
                          <option value="">{t("tp.useSaved")}</option>
                          {saved.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      )}
                      {emails.length > 1 && (
                        <button type="button" onClick={() => setEmails((all) => all.filter((_, j) => j !== i))} title={t("gd.remove")} className="grid size-7 place-items-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600">
                          <Trash2 aria-hidden="true" className="size-3.5" />
                          <span className="sr-only">{t("gd.remove")}</span>
                        </button>
                      )}
                    </div>
                    <Input value={e.subject} placeholder={t("gd.subject")} maxLength={500} aria-label={t("gd.subject")}
                      onFocus={(ev) => { focus.current = { i, field: "subject", el: ev.currentTarget }; }} onChange={(ev) => edit(i, { subject: ev.target.value })} />
                    <textarea value={e.body} aria-label={t("gd.body")} className={textarea} maxLength={20000}
                      onFocus={(ev) => { focus.current = { i, field: "body", el: ev.currentTarget }; }} onChange={(ev) => edit(i, { body: ev.target.value })} />
                  </div>
                </div>
              ))}
              {emails.length < 6 && (
                <button type="button" onClick={() => setEmails((all) => [...all, { waitDays: 3, subject: all.length ? `Re: ${all[0].subject}` : "", body: "" }])}
                  className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 py-3 text-[13px] text-slate-600 hover:border-sky-300 hover:bg-sky-50/40 hover:text-sky-700">
                  <Plus aria-hidden="true" className="size-4" />
                  {t("gd.addFollowUp")}
                </button>
              )}
              <p className="text-[12px] text-slate-500">{t("gd.emailsHint")}</p>
            </div>
          )}

          {key === "review" && (
            <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-[13px]">
              <Row label={t("gd.name")} value={name} onEdit={() => go(0)} />
              <Row label={t("gd.step.sender")} value={mailboxes.filter((m) => senders.includes(m.id)).map((m) => m.email).join(", ")} onEdit={() => go(1)} />
              <Row label={t("gd.step.audience")} value={audienceLabel} onEdit={() => go(2)} />
              <Row label={t("gd.step.emails")} value={emails.map((e, i) => (i ? `+${e.waitDays}${t("gd.d")} · ` : "") + e.subject).join("\n")} onEdit={() => go(3)} />
              <Row label={t("gd.schedule")} value={t("gd.scheduleText", { tz: timezone })} />
            </dl>
          )}
          {key === "review" && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-white p-3 text-[13px]">
            <span role="status" className={selection?.status === "ready" ? "text-slate-700" : "text-amber-900"}>
              {checking ? t("gd.checkingAudience") : selection?.status === "ready" ? t("gd.audienceSize", { n: selection.count })
                : selection ? t(`gd.audience.${selection.status}`) : t("gd.checkAudience")}
            </span>
            <Button type="button" variant="secondary" disabled={checking} onClick={() => { setProblem(null); refreshAudience(); }}>{t("gd.recheck")}</Button>
          </div>}
          {key === "review" && <p className="mt-3 text-[12px] text-slate-500">{t("gd.reviewHint")}</p>}
        </div>

        {problem && <Alert>{problem}</Alert>}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
          {step > 0 ? (
            <Button type="button" variant="secondary" onClick={() => go(step - 1)}>
              <ArrowLeft aria-hidden="true" className="size-4" />
              {t("gd.back")}
            </Button>
          ) : <Link href="/app/campaigns/new" className="text-[12px] text-slate-500 hover:text-slate-700">{t("gd.advanced")}</Link>}
          {step < STEPS.length - 1 ? (
            <Button type="button" onClick={() => go(step + 1)}>
              {t("gd.next")}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Button>
          ) : (
            <Button type="submit" disabled={checking || selection?.status !== "ready"}>
              <Rocket aria-hidden="true" className="size-4" />
              {t("gd.create")}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

function Choice({ checked, disabled, onPick, title, text }: { checked: boolean; disabled?: boolean; onPick: () => void; title: string; text?: string }) {
  return (
    <button type="button" disabled={disabled} onClick={onPick} aria-pressed={checked}
      className={`flex items-center gap-3 rounded-lg border p-3 text-left disabled:opacity-50 ${checked ? "border-sky-400 bg-sky-50/60 ring-2 ring-sky-100" : "border-slate-200 bg-white hover:border-slate-300"}`}>
      <span aria-hidden="true" className={`grid size-4 shrink-0 place-items-center rounded-full border ${checked ? "border-sky-600 bg-sky-600" : "border-slate-300"}`}>
        {checked && <span className="size-1.5 rounded-full bg-white" />}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-slate-900">{title}</span>
        {text && <span className="block text-[12px] text-slate-500">{text}</span>}
      </span>
    </button>
  );
}
function Empty({ icon: Icon, text, action }: { icon: typeof Inbox; text: string; action: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-slate-300 px-6 py-10 text-center">
      <Icon aria-hidden="true" className="size-6 text-slate-300" />
      <p className="max-w-md text-[13px] text-slate-600">{text}</p>
      {action && <div className="flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
function Row({ label, value, onEdit }: { label: string; value: string; onEdit?: () => void }) {
  const t = useT();
  return (
    <div className="flex items-start gap-4 px-4 py-3">
      <dt className="w-28 shrink-0 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase sm:w-36">{label}</dt>
      <dd className="min-w-0 flex-1 whitespace-pre-line break-words text-slate-900">{value}</dd>
      {onEdit && <button type="button" onClick={onEdit} className="shrink-0 text-[12px] text-sky-700 hover:underline">{t("gd.edit")}</button>}
    </div>
  );
}

// Writes every email of the sequence from a three-part brief; the result lands in the editable fields below.
function AiWriter({ ai, canManage, waits, onWritten }: { ai: "ready" | "setup"; canManage: boolean; waits: number[]; onWritten: (emails: { subject: string; body: string }[]) => void }) {
  const t = useT();
  const [offer, setOffer] = useState("");
  const [audience, setAudience] = useState("");
  const [result, setResult] = useState("");
  const [tone, setTone] = useState<"friendly" | "direct" | "formal">("friendly");
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [written, setWritten] = useState(false);
  const [pending, start] = useTransition();
  if (ai === "setup") {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-[12.5px] text-slate-600">
        <Sparkles aria-hidden="true" className="size-4 text-sky-600" />
        <span className="min-w-0 flex-1">{t("gd.aiSetup")} {!canManage && t("gd.aiSetupAsk")}</span>
        {canManage && <Link href="/app/settings/ai" className={buttonClass("secondary")}>{t("gd.aiSetupLink")}</Link>}
      </div>
    );
  }
  function write() {
    if ([offer, audience, result].some((v) => v.trim().length < 3)) {
      setNote({ tone: "error", text: t("gd.aiNeedAll") });
      return;
    }
    setNote(null);
    start(async () => {
      const res = await writeGuidedSequence({ offer, audience, result, tone, waits });
      if (!res.ok) {
        setNote({ tone: "error", text: res.error });
        return;
      }
      onWritten(res.emails);
      setWritten(true);
      setNote({ tone: "info", text: t("gd.aiDone") });
    });
  }
  // Enter in a brief field writes instead of moving to the next step.
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!pending) write();
    }
  };
  return (
    <section className="flex flex-col gap-3 rounded-md border border-sky-200 bg-sky-50/50 p-4">
      <div className="flex items-start gap-2">
        <Sparkles aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-sky-600" />
        <div>
          <h3 className="text-[13px] font-semibold text-slate-900">{t("gd.aiTitle")}</h3>
          <p className="text-[12px] text-slate-600">{t("gd.aiLead", { n: waits.length })}</p>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label={t("gd.aiOffer")}>
          <Input value={offer} onChange={(e) => setOffer(e.target.value)} onKeyDown={onKey} maxLength={500} placeholder={t("gd.aiOfferPh")} />
        </Field>
        <Field label={t("gd.aiAudience")}>
          <Input value={audience} onChange={(e) => setAudience(e.target.value)} onKeyDown={onKey} maxLength={500} placeholder={t("gd.aiAudiencePh")} />
        </Field>
        <Field label={t("gd.aiResult")}>
          <Input value={result} onChange={(e) => setResult(e.target.value)} onKeyDown={onKey} maxLength={500} placeholder={t("gd.aiResultPh")} />
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("gd.aiTone")}>
          <Select value={tone} onChange={(e) => setTone(e.target.value as typeof tone)} className="w-auto!">
            <option value="friendly">{t("gd.toneFriendly")}</option>
            <option value="direct">{t("gd.toneDirect")}</option>
            <option value="formal">{t("gd.toneFormal")}</option>
          </Select>
        </Field>
        <Button type="button" onClick={write} disabled={pending} className="gap-1.5">
          {pending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : <Sparkles aria-hidden="true" className="size-3.5" />}
          {pending ? t("gd.aiWorking") : t(written ? "gd.aiAgain" : "gd.aiWrite")}
        </Button>
        <span className="text-[11.5px] text-slate-500">{t("gd.aiReplaces")}</span>
      </div>
      {note && <Alert tone={note.tone}>{note.text}</Alert>}
    </section>
  );
}
