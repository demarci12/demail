"use client";
import { useState } from "react";
import Link from "next/link";

export default function SpfToolPage() {
  const [domain, setDomain] = useState("");
  const [includes, setIncludes] = useState("_spf.google.com");
  const [ipv4, setIpv4] = useState("");
  const [softFail, setSoftFail] = useState(false);
  const [record, setRecord] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true); setRecord(null); setError(null);
    try {
      const res = await fetch("/api/tools/spf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain,
          includes: includes.split(",").map((s) => s.trim()).filter(Boolean),
          ipv4: ipv4.split(",").map((s) => s.trim()).filter(Boolean),
          ipv6: [],
          softFail,
        }),
      });
      const data = await res.json();
      if (data.error) setError(data.error); else setRecord(data.record);
    } catch { setError("Request failed."); }
    finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md">
        <Link href="/tools" className="mb-4 inline-block text-xs text-slate-500 hover:underline">All tools</Link>
        <h1 className="text-xl font-semibold text-slate-900">SPF record generator</h1>
        <p className="mt-1 text-sm text-slate-500">Build a TXT record for your sending domain.</p>
        <form onSubmit={generate} className="mt-6 flex flex-col gap-3">
          <input className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100" placeholder="yourdomain.com" value={domain} onChange={(e) => setDomain(e.target.value)} required />
          <input className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100" placeholder="Includes (comma separated, e.g. _spf.google.com)" value={includes} onChange={(e) => setIncludes(e.target.value)} />
          <input className="rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100" placeholder="IPv4 addresses (comma separated)" value={ipv4} onChange={(e) => setIpv4(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={softFail} onChange={(e) => setSoftFail(e.target.checked)} />
            Soft fail (~all) instead of hard fail (-all)
          </label>
          <button type="submit" disabled={loading} className="rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50">
            {loading ? "Generating..." : "Generate"}
          </button>
        </form>
        {error === "rate_limited" && <p className="mt-3 text-sm text-amber-700">Rate limit reached. Try again in an hour.</p>}
        {error && error !== "rate_limited" && <p className="mt-3 text-sm text-red-600">{error}</p>}
        {record && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <p className="mb-1 text-xs text-slate-500">Paste this as a TXT record on <code>@</code> or <code>{domain}</code></p>
            <pre className="whitespace-pre-wrap break-all font-mono text-xs text-slate-800">{record}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
