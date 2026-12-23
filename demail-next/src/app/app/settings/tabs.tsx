"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Receipt, Bot, Building2, Cable, Code2, Database, FolderInput, HeartPulse, MessageSquare, Palette, ScrollText, ShieldCheck, Sparkles, UserRound, Users, Webhook } from "lucide-react";

const ICONS: Record<string, typeof Bot> = {
  "/app/settings/billing": Receipt,
  "/app/settings/profile": UserRound,
  "/app/settings/workspace": Building2,
  "/app/settings/members": Users,
  "/app/settings/security": ShieldCheck,
  "/app/settings/health": HeartPulse,
  "/app/settings/branding": Palette,
  "/app/settings/ai": Sparkles,
  "/app/settings/crm": Cable,
  "/app/settings/slack": MessageSquare,
  "/app/settings/enrichment": Bot,
  "/app/settings/api": Code2,
  "/app/settings/webhooks": Webhook,
  "/app/settings/audit": ScrollText,
  "/app/settings/data": Database,
  "/app/settings/move": FolderInput,
};

// Settings tab bar: active tab gets the sky underline; on narrow screens the strip scrolls, fades its cut-off edge and keeps the active tab in view.
export function SettingsTabs({ items }: { items: { group: string; href: string; label: string }[] }) {
  const path = usePathname();
  return (
    <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur md:top-14">
    <nav aria-label="Settings" className="flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6 lg:px-8 [&::-webkit-scrollbar]:hidden">
      {items.map(({ group, href, label }, i) => {
        const Icon = ICONS[href] ?? Bot;
        const active = path === href || path.startsWith(`${href}/`);
        const divider = i > 0 && items[i - 1].group !== group;
        return (
          <span key={href} className="flex shrink-0 items-center gap-1">
          {divider && <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-200" />}
          <Link href={href} aria-current={active ? "page" : undefined}
            ref={active ? (el) => { el?.scrollIntoView({ block: "nearest", inline: "nearest" }); } : undefined}
            className={`relative inline-flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-[12.5px] ${active ? "font-medium text-slate-900" : "text-slate-500 hover:text-slate-900"}`}>
            <Icon aria-hidden="true" className="size-3.5" />
            {label}
            {active && <span aria-hidden="true" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-sky-600" />}
          </Link>
          </span>
        );
      })}
    </nav>
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white to-transparent lg:hidden" />
    </div>
  );
}
