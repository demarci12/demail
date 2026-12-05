"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavigationSection = {
  label: string;
  links: { href: string; label: string; count?: number }[];
};

export function WorkspaceNavigation({ sections, label }: { sections: NavigationSection[]; label: string }) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const destinations = sections.flatMap((section) => section.links);
  const active = destinations.find(({ href }) => href === pathname)
    ?? destinations.find(({ href }) => href !== "/app" && pathname.startsWith(href + "/"));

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
        className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 md:hidden"
        aria-controls="workspace-navigation"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="min-w-0 text-left">
          <span className="block text-xs text-slate-500">{label}</span>
          {active && <span className="block truncate text-slate-900">{active.label}</span>}
        </span>
        <span aria-hidden="true" className="text-lg leading-none">{expanded ? "−" : "+"}</span>
      </button>
      <nav id="workspace-navigation" aria-label={label} className={expanded ? "mt-3 md:mt-0" : "hidden md:block"}>
        {sections.map((section) => (
          <section key={section.label} className="mb-4 last:mb-0">
            <h2 className="mb-1 px-2 text-[0.6875rem] font-semibold tracking-wider text-slate-500 uppercase">{section.label}</h2>
            <ul className="grid gap-0.5 sm:grid-cols-2 md:grid-cols-1">
              {section.links.map(({ href, label: title, count }) => {
                const exact = pathname === href;
                const current = exact || (href !== "/app" && pathname.startsWith(href + "/"));
                return (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={() => setExpanded(false)}
                      aria-current={exact ? "page" : current ? "location" : undefined}
                      className={`flex min-h-9 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${current ? "bg-teal-100 font-semibold text-teal-950" : "text-slate-700 hover:bg-slate-100 hover:text-slate-950"}`}
                    >
                      <span className="min-w-0 truncate">{title}</span>
                      {!!count && <span className="rounded-full bg-teal-700 px-1.5 text-xs leading-5 font-medium text-white">{count}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>
    </div>
  );
}
