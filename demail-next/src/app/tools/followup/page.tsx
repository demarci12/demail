"use client";
import { useState } from "react";
import Link from "next/link";

export default function FollowUpToolPage() {
  const [context, setContext] = useState("");
  const [body, setBody] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setBody(null); setError(null);
    try {
      const res = await fetch("/api/tools/followup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ context }) });
      const data = await res.json();
      if (data.error) setError(data.ai_unavailable ? "AI is not available on this instance." : data.error);
      else setBody(data.body ?? "");
    } catch { setError("Request failed."); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <Link href="/tools" className="mb-4 inline-block text-xs text-slate-500 hover:underline">All tools</Link>
        <h1 className="text-xl font-semibold text-slate-900">Follow-up email generator</h1>
        <p className="mt-1 text-sm text-slate-500">Describe the context and get a short follow-up email body.</p>
        <form onSubmit={generate} className="mt-6 flex flex-col gap-3">
          <textarea className="h-24 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100" placeholder="Context: e.g. sent a cold email last week about our recruiting tool, no reply yet" value={context} onChange={(e) => setContext(e.target.value)} required />
          <button type="submit" disabled={loading} className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">
            {loading ? "Generating..." : "Generate"}
          </button>
        </form>
        {error === "rate_limited" && <p className="mt-3 text-sm text-amber-700">Rate limit reached. Try again in an hour.</p>}
        {error && error !== "rate_limited" && <p className="mt-3 text-sm text-red-600">{error}</p>}
        {body && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <pre className="whitespace-pre-wrap font-mono text-xs text-slate-800">{body}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
