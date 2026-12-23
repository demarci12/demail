import Link from "next/link";

const TOOLS = [
  { href: "/tools/verify", title: "Email verifier", desc: "Check whether an address is deliverable." },
  { href: "/tools/spf", title: "SPF generator", desc: "Build a valid SPF DNS record." },
  { href: "/tools/dmarc", title: "DMARC generator", desc: "Build a DMARC DNS record." },
  { href: "/tools/spam-check", title: "Spam word checker", desc: "Find words that may trigger filters." },
  { href: "/tools/subject", title: "Subject line generator", desc: "Get AI-written subject line ideas." },
  { href: "/tools/followup", title: "Follow-up generator", desc: "Draft a short follow-up email with AI." },
];

export default function ToolsIndexPage() {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-xl font-semibold text-slate-900">Free email tools</h1>
        <p className="mt-1 text-sm text-slate-500">No sign-in required. Rate-limited.</p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {TOOLS.map((t) => (
            <li key={t.href}>
              <Link href={t.href} className="block rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm hover:border-slate-300">
                <span className="font-medium text-slate-900">{t.title}</span>
                <span className="mt-0.5 block text-slate-500">{t.desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
