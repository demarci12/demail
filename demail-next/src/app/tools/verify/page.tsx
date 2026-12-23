"use client";
import { useState } from "react";
import Link from "next/link";

export default function VerifyToolPage() {
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<{ status?: string; reason?: string | null; suggestion?: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setResult(null); setError(null);
    try {
      const res = await fetch("/api/tools/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const data = await res.json();
      if (data.error) { setError(data.error); } else { setResult(data); }
    } catch { setError("Request failed."); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <Link href="/tools" className="mb-4 inline-block text-xs text-slate-500 hover:underline">All tools</Link>
        <h1 className="text-xl font-semibold text-slate-900">Email verifier</h1>
        <p className="mt-1 text-sm text-slate-500">Checks syntax, MX records, disposable domain and known typos. No SMTP probe.</p>
        <form onSubmit={check} className="mt-6 flex gap-2">
          <input
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="user@example.com"
            required
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
          >
            {loading ? "Checking..." : "Check"}
          </button>
        </form>
        {error === "rate_limited" && <p className="mt-3 text-sm text-amber-700">Rate limit reached. Try again in an hour.</p>}
        {error && error !== "rate_limited" && <p className="mt-3 text-sm text-red-600">{error}</p>}
        {result && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
            <p><span className="font-medium">Status:</span> {result.status}</p>
            {result.reason && <p><span className="font-medium">Reason:</span> {result.reason}</p>}
            {result.suggestion && <p><span className="font-medium">Did you mean:</span> {result.suggestion}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
