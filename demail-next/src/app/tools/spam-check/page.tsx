"use client";
import { useState } from "react";
import Link from "next/link";

export default function SpamCheckToolPage() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ found: string[]; count: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setResult(null); setError(null);
    try {
      const res = await fetch("/api/tools/spam-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const data = await res.json();
      if (data.error) setError(data.error); else setResult(data);
    } catch { setError("Request failed."); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <Link href="/tools" className="mb-4 inline-block text-xs text-slate-500 hover:underline">All tools</Link>
        <h1 className="text-xl font-semibold text-slate-900">Spam word checker</h1>
        <p className="mt-1 text-sm text-slate-500">Paste your subject line or email body to find words that may trigger spam filters.</p>
        <form onSubmit={check} className="mt-6 flex flex-col gap-3">
          <textarea
            className="h-32 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste your email subject or body here..."
            required
          />
          <button type="submit" disabled={loading} className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">
            {loading ? "Checking..." : "Check"}
          </button>
        </form>
        {error === "rate_limited" && <p className="mt-3 text-sm text-amber-700">Rate limit reached. Try again in an hour.</p>}
        {error && error !== "rate_limited" && <p className="mt-3 text-sm text-red-600">{error}</p>}
        {result && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
            {result.count === 0 ? (
              <p className="text-green-700">No spam words found.</p>
            ) : (
              <>
                <p className="mb-2 font-medium text-amber-700">{result.count} spam word{result.count === 1 ? "" : "s"} found:</p>
                <ul className="flex flex-wrap gap-1">
                  {result.found.map((w) => (
                    <li key={w} className="rounded bg-amber-50 px-2 py-0.5 text-xs text-amber-800">{w}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
