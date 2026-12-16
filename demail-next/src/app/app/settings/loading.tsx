const bar = "animate-pulse rounded bg-slate-100";

// Settings keeps its tab bar while a tab loads; only the content area waits.
export default function Loading() {
  return (
    <div className="flex max-w-2xl flex-col gap-4" aria-busy="true">
      {[0, 1, 2].map((i) => <div key={i} className="flex flex-col gap-2 rounded-md border border-slate-200 p-4"><span className={`h-2.5 w-24 ${bar}`} /><span className={`h-8 w-full ${bar}`} /></div>)}
    </div>
  );
}
