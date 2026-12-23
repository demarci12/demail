// SPF and DMARC record generators. Pure functions, no network calls.

export type SpfRecord = {
  domain: string;
  includes: string[];
  ipv4: string[];
  ipv6: string[];
  softFail: boolean;
};

export function generateSpf(opts: SpfRecord): string {
  const parts = [`v=spf1`];
  for (const inc of opts.includes) {
    const d = inc.trim();
    if (d) parts.push(`include:${d}`);
  }
  for (const ip of opts.ipv4) {
    const a = ip.trim();
    if (a) parts.push(`ip4:${a}`);
  }
  for (const ip of opts.ipv6) {
    const a = ip.trim();
    if (a) parts.push(`ip6:${a}`);
  }
  parts.push(opts.softFail ? "~all" : "-all");
  return parts.join(" ");
}

export type DmarcRecord = {
  domain: string;
  policy: "none" | "quarantine" | "reject";
  pct: number;
  rua: string;
  ruf: string;
  sp: "none" | "quarantine" | "reject" | "";
  adkim: "r" | "s";
  aspf: "r" | "s";
};

export function generateDmarc(opts: DmarcRecord): string {
  const parts = [`v=DMARC1`, `p=${opts.policy}`];
  if (opts.sp) parts.push(`sp=${opts.sp}`);
  if (opts.pct < 100) parts.push(`pct=${opts.pct}`);
  if (opts.adkim === "s") parts.push("adkim=s");
  if (opts.aspf === "s") parts.push("aspf=s");
  const rua = opts.rua.trim();
  if (rua) parts.push(`rua=${rua.startsWith("mailto:") ? rua : `mailto:${rua}`}`);
  const ruf = opts.ruf.trim();
  if (ruf) parts.push(`ruf=${ruf.startsWith("mailto:") ? ruf : `mailto:${ruf}`}`);
  return parts.join("; ");
}

// Hostname for the DMARC TXT record.
export function dmarcHost(domain: string): string {
  return `_dmarc.${domain.replace(/^@\.?/, "")}`;
}
