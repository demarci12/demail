"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, Blocks, Bot, Building2, Cable, ChevronDown, ChevronRight, Settings, Code2, FileText, Filter, Globe, HeartPulse, Inbox, Handshake, LayoutDashboard, LayoutTemplate, LineChart,
  Mail, Map, Megaphone, Menu, ScrollText, ShieldCheck, ShieldOff, Sparkles, Users, Webhook, Workflow, X, type LucideIcon,
} from "lucide-react";
import { UnreadThreads } from "@/components/unread-threads";

export type NavigationSection = {
  label: string;
  collapsible?: boolean;
  links: { href: string; label: string; count?: number }[];
};

const ICONS: Record<string, LucideIcon> = {
  "/app": LayoutDashboard,
  "/app/analytics": LineChart,
  "/app/unibox": Inbox,
  "/app/campaigns": Megaphone,
  "/app/templates": LayoutTemplate,
  "/app/deals": Handshake,
  "/app/mailboxes": Mail,
  "/app/deliverability": BarChart3,
  "/app/contacts": Users,
  "/app/segments": Filter,
  "/app/leads": Map,
  "/app/suppression": ShieldOff,
  "/app/forms": FileText,
  "/app/website": Globe,
  "/app/automations": Workflow,
  "/app/settings/ai": Sparkles,
  "/app/settings/crm": Cable,
  "/app/settings/enrichment": Bot,
  "/app/settings/api": Code2,
  "/app/settings/webhooks": Webhook,
  "/app/settings/members": Users,
  "/app/settings/health": HeartPulse,
  "/app/settings/security": ShieldCheck,
  "/app/settings/audit": ScrollText,
  "/app/agency": Building2,
  "/app/settings": Settings,
};

function findActive(sections: NavigationSection[], pathname: string) {
  const destinations = sections.flatMap((section) => section.links);
  return destinations.find(({ href }) => href === pathname)
    ?? destinations
      .filter(({ href }) => href !== "/app" && pathname.startsWith(href + "/"))
      .sort((a, b) => b.href.length - a.href.length)[0];
}

// Top bar breadcrumb: workspace, then the section the current page belongs to.
export function CurrentSection({ sections, workspace }: { sections: NavigationSection[]; workspace: string }) {
  const pathname = usePathname();
  const active = findActive(sections, pathname);
  const deeper = active && pathname !== active.href;
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
      <span className="truncate text-slate-500">{workspace}</span>
      {active && (
        <>
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-slate-300" />
          {deeper ? (
            <Link href={active.href} className="truncate font-medium text-slate-900 hover:text-sky-700">{active.label}</Link>
          ) : (
            <span aria-current="page" className="truncate font-medium text-slate-900">{active.label}</span>
          )}
        </>
      )}
    </nav>
  );
}

export function WorkspaceNavigation({ sections, label, organizationId }: { sections: NavigationSection[]; label: string; organizationId: string }) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const active = findActive(sections, pathname);

  return (
    <div onKeyDown={(event) => {
      if (event.key === "Escape" && expanded && toggle.current?.getClientRects().length) {
        event.preventDefault();
        setExpanded(false);
        toggle.current.focus();
      }
    }}>
      <button
        ref={toggle}
        type="button"
        className="flex h-9 w-full items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-slate-700 shadow-xs md:hidden"
        aria-controls="workspace-navigation"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <X aria-hidden="true" className="size-4 text-slate-500" /> : <Menu aria-hidden="true" className="size-4 text-slate-500" />}
        <span className="sr-only">{label}: </span>
        <span className="min-w-0 truncate text-left text-slate-900">{active?.label ?? label}</span>
      </button>
      <nav id="workspace-navigation" aria-label={label} className={expanded ? "mt-3 md:mt-0" : "hidden md:block"}>
        {sections.map((section, index) => {
          // A collapsible group starts closed, but opens by itself while one of its pages is open.
          const holdsActive = section.links.some((l) => l.href === active?.href);
          const open = !section.collapsible || (moreOpen ?? holdsActive);
          return (
          <section key={section.label || index} className="mb-4 last:mb-0">
            {section.collapsible ? (
              <button type="button" aria-expanded={open} aria-controls={`nav-group-${index}`} onClick={() => setMoreOpen(!open)}
                className="mb-1 flex w-full items-center gap-1 rounded px-2.5 text-[10px] font-medium tracking-[0.14em] text-slate-400 uppercase hover:text-slate-600">
                {section.label}
                <ChevronDown aria-hidden="true" className={`size-3 transition-transform ${open ? "" : "-rotate-90"}`} />
              </button>
            ) : section.label ? (
              <h2 className="mb-1 px-2.5 text-[10px] font-medium tracking-[0.14em] text-slate-400 uppercase">{section.label}</h2>
            ) : null}
            <ul id={`nav-group-${index}`} hidden={!open} className="grid gap-px sm:grid-cols-2 md:grid-cols-1">
              {section.links.map(({ href, label: title, count }) => {
                const exact = pathname === href;
                const current = active?.href === href;
                const Icon = ICONS[href] ?? Blocks;
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={() => setExpanded(false)}
                      aria-current={exact ? "page" : current ? "location" : undefined}
                      className={`group flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-600 ${current ? "bg-slate-200/70 font-medium text-slate-900" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}
                    >
                      <Icon aria-hidden="true" strokeWidth={1.75} className={`size-4 shrink-0 ${current ? "text-slate-900" : "text-slate-400 group-hover:text-slate-600"}`} />
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                      {count !== undefined && <UnreadThreads organizationId={organizationId} unread={count} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
          );
        })}
      </nav>
    </div>
  );
}
