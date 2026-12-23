"use client";
import { useState } from "react";
import Link from "next/link";

export default function SubjectToolPage() {
  const [brief, setBrief] = useState("");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setSubjects([]); setError(null);
    try {
      const res = await fetch("/api/tools/subject", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief }) });
      const data = await res.json();
      if (data.error) setError(data.ai_unavailable ? "AI is not available on this instance." : data.error);
      else setSubjects(data.subjects ?? []);
    } catch { setError("Request failed."); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <Link href="/tools" className="mb-4 inline-block text-xs text-slate-500 hover:underline">All tools</Link>
        <h1 className="text-xl font-semibold text-slate-900">Subject line generator</h1>
        <p className="mt-1 text-sm text-slate-500">Describe your email in a sentence and get three subject line ideas.</p>
        <form onSubmit={generate} className="mt-6 flex flex-col gap-3">
          <input className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100" placeholder="Brief: e.g. cold outreach to HR managers about hiring software" value={brief} onChange={(e) => setBrief(e.target.value)} required />
          <button type="submit" disabled={loading} className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">
            {loading ? "Generating..." : "Generate"}
          </button>
        </form>
        {error === "rate_limited" && <p className="mt-3 text-sm text-amber-700">Rate limit reached. Try again in an hour.</p>}
        {error && error !== "rate_limited" && <p className="mt-3 text-sm text-red-600">{error}</p>}
        {subjects.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2">
            {subjects.map((s, i) => (
              <li key={i} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-800">{s}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
