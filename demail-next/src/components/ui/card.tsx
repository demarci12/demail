import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Message } from "./message";
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-lg border border-slate-200 bg-white p-5 ${className}`}>{children}</div>;
}
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 pb-4">
      <h1 className="min-w-0 max-w-full text-lg font-semibold tracking-tight text-slate-900 [overflow-wrap:anywhere]">{title}</h1>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
// Small uppercase label above a group, as in the Warmbly dashboard.
export function SectionLabel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <h2 className={`text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase ${className}`}>{children}</h2>;
}
export function Alert({ children, tone = "error" }: { children: ReactNode; tone?: "error" | "info" }) {
  const cls = tone === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-sky-200 bg-sky-50 text-sky-800";
  return <p className={`rounded-md border px-3 py-2 text-[13px] ${cls}`}>{typeof children === "string" ? <Message text={children} /> : children}</p>;
}
// An empty list: what it holds, why nothing is there and the one next step.
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 p-5 text-[13px]">
      <p className="font-medium text-slate-800">{title}</p>
      {children && <p className="max-w-prose text-slate-500">{children}</p>}
      {action}
    </div>
  );
}
// Full-width page header strip: section label, a short meta line and actions, as on Warmbly list pages.
export function PageStrip({ label, back, children, actions }: { label: ReactNode; back?: { href: string; text: string }; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2 sm:px-6 lg:px-8">
      {back && (
        <>
          <Link href={back.href} className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-900">
            <ArrowLeft aria-hidden="true" className="size-3.5" />
            {back.text}
          </Link>
          <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
        </>
      )}
      <h1 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{label}</h1>
      {children && (
        <>
          <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
          <span className="min-w-0 truncate text-[13px] text-slate-700">{children}</span>
        </>
      )}
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
// A page in the Warmbly frame: full-width header strip over padded content.
export function PageFrame({ label, back, meta, actions, className = "", children }: { label: ReactNode; back?: { href: string; text: string }; meta?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={label} back={back} actions={actions}>{meta}</PageStrip>
      <div className={`flex flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8 ${className}`}>{children}</div>
    </div>
  );
}
