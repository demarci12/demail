import type { ReactNode } from "react";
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
  return <p className={`rounded-md border px-3 py-2 text-[13px] ${cls}`}>{children}</p>;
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
