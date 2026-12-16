import { getT } from "@/lib/i18n/server";

const bar = "animate-pulse rounded bg-slate-100";

// Loading outlines shaped like the page that is coming, so the layout does not jump when it arrives.
export async function PageSkeleton({ variant = "list", label }: { variant?: "list" | "inbox" | "board" | "cards" | "settings"; label?: string }) {
  const t = await getT();
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8" aria-busy="true" aria-label={t("ld.loading")}>
      <div className="flex min-h-12 items-center gap-3 border-b border-slate-200 px-4 py-2.5 sm:px-6 lg:px-8">
        {label ? <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{label}</span> : <span className={`h-2.5 w-20 ${bar}`} />}
        <span className={`ml-auto h-7 w-24 ${bar}`} />
      </div>
      {variant === "inbox" ? (
        <div className="flex min-h-[60vh]">
          <div className="flex w-full flex-col gap-px border-r border-slate-200 md:w-80">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className="flex flex-col gap-1.5 border-b border-slate-100 px-4 py-3"><span className={`h-3 w-32 ${bar}`} /><span className={`h-2.5 w-48 ${bar}`} /></div>
            ))}
          </div>
          <div className="hidden flex-1 flex-col gap-3 p-6 md:flex"><span className={`h-4 w-64 ${bar}`} /><span className={`h-40 w-full ${bar}`} /></div>
        </div>
      ) : variant === "board" ? (
        <div className="flex gap-3 overflow-hidden px-4 py-6 sm:px-6 lg:px-8">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex w-64 shrink-0 flex-col gap-2 rounded-md bg-slate-50 p-2"><span className={`h-3 w-24 ${bar}`} /><span className={`h-16 w-full ${bar} bg-white`} /><span className={`h-16 w-full ${bar} bg-white`} /></div>
          ))}
        </div>
      ) : variant === "cards" ? (
        <div className="grid gap-3 px-4 py-6 sm:grid-cols-2 sm:px-6 lg:grid-cols-3 lg:px-8">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className={`h-28 ${bar} rounded-md`} />)}
        </div>
      ) : variant === "settings" ? (
        <div className="flex max-w-2xl flex-col gap-4 px-4 py-6 sm:px-6 lg:px-8">
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="flex flex-col gap-2 rounded-md border border-slate-200 p-4"><span className={`h-2.5 w-24 ${bar}`} /><span className={`h-8 w-full ${bar}`} /></div>)}
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-4 py-6 sm:px-6 lg:px-8">
          <div className="flex gap-2"><span className={`h-8 w-56 ${bar}`} /><span className={`h-8 w-24 ${bar}`} /></div>
          <div className="overflow-hidden rounded-md border border-slate-200">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 last:border-0"><span className={`h-3 w-40 ${bar}`} /><span className={`h-3 w-24 ${bar}`} /><span className={`ml-auto h-3 w-16 ${bar}`} /></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
