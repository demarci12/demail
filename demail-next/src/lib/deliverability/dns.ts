import "server-only";
import type { MessageKey } from "@/lib/i18n";
import { resolveCname, resolveTxt } from "node:dns/promises";

export type CheckStatus = "pass" | "missing" | "fail" | "unknown";
export type ProviderHint = "google" | "microsoft" | "resend" | "other";
export type DomainCheck = {
  spf: { status: CheckStatus; record: string | null };
  dkim: { status: CheckStatus };
  dmarc: { status: CheckStatus; record: string | null; policy: string | null };
};

const TIMEOUT_MS = 4000;
const SPF_INCLUDE: Record<ProviderHint, string | null> = {
  google: "_spf.google.com",
  microsoft: "spf.protection.outlook.com",
  resend: null,
  other: null,
};

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("dns timeout")), TIMEOUT_MS))]);
}

// An empty list means the name has no TXT answer; null means the lookup itself failed, which proves nothing about the record.
async function txt(name: string): Promise<string[] | null> {
  try {
    return (await withTimeout(resolveTxt(name))).map((chunks) => chunks.join(""));
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    return code === "ENODATA" || code === "ENOTFOUND" ? [] : null;
  }
}

async function cname(name: string): Promise<string[] | null> {
  try {
    return await withTimeout(resolveCname(name));
  } catch {
    return null;
  }
}

// Only a name with no TXT answer counts as missing; a timeout or resolver error is "error" so callers keep the current state.
export async function checkPortalTxt(hostname: string, token: string): Promise<"found" | "missing" | "error"> {
  let records: string[];
  try {
    records = (await withTimeout(resolveTxt(`_demail.${hostname}`))).map((chunks) => chunks.join(""));
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    return code === "ENODATA" || code === "ENOTFOUND" ? "missing" : "error";
  }
  return records.some((r) => r.trim() === `demail-verify=${token}`) ? "found" : "missing";
}
export function dkimSelectors(providerHint: ProviderHint, userSelector: string | null): string[] {
  const base = providerHint === "google" ? ["google"] : providerHint === "microsoft" ? ["selector1", "selector2"] : providerHint === "resend" ? ["resend"] : ["google", "selector1", "selector2", "resend"];
  return [...new Set([...(userSelector ? [userSelector] : []), ...base])];
}

export async function checkDomain(domain: string, providerHint: ProviderHint, dkimSelector: string | null, exactSelector = false): Promise<DomainCheck> {
  const [rootTxt, dmarcTxt] = await Promise.all([txt(domain), txt(`_dmarc.${domain}`)]);

  const spfRecords = (rootTxt ?? []).filter((r) => /^v=spf1(\s|$)/i.test(r));
  let spf: DomainCheck["spf"];
  if (!rootTxt) spf = { status: "unknown", record: null };
  else if (spfRecords.length === 0) spf = { status: "missing", record: null };
  else if (spfRecords.length > 1) spf = { status: "fail", record: spfRecords.join("\n") };
  else {
    const record = spfRecords[0];
    const include = SPF_INCLUDE[providerHint];
    const strictAll = /\s[~-]all\s*$/i.test(record);
    const hasInclude = !include || record.toLowerCase().includes(`include:${include}`);
    // A redirect hands the policy to another domain's record, which this check does not follow.
    const redirected = /\sredirect=/i.test(record) && !/\s[~\-?+]?all(\s|$)/i.test(record);
    spf = { status: redirected ? "unknown" : strictAll && hasInclude ? "pass" : "fail", record };
  }

  const dmarcRecord = (dmarcTxt ?? []).find((r) => /^v=DMARC1\s*;?/i.test(r)) ?? null;
  const policy = dmarcRecord?.match(/;\s*p=([a-z]+)/i)?.[1]?.toLowerCase() ?? null;
  const dmarc: DomainCheck["dmarc"] = dmarcRecord ? { status: policy ? "pass" : "fail", record: dmarcRecord, policy } : { status: dmarcTxt ? "missing" : "unknown", record: null, policy: null };

  // The selector cannot be known, so no hit means unknown rather than missing.
  let dkim: CheckStatus = "unknown";
  for (const selector of exactSelector && dkimSelector ? [dkimSelector] : dkimSelectors(providerHint, dkimSelector)) {
    const host = `${selector}._domainkey.${domain}`;
    const [c, t] = await Promise.all([cname(host), txt(host)]);
    if ((c && c.length) || (t && t.some((r) => /v=DKIM1|p=/i.test(r)))) {
      dkim = "pass";
      break;
    }
  }
  return { spf, dkim: { status: dkim }, dmarc };
}

export type PublishRecords = {
  spf: { host: string; value: string | null; note: MessageKey };
  dmarc: { host: string; value: string };
  dkim: { host: string; note: MessageKey };
};

// Two SPF records on one domain make receivers ignore both. The check stores them one per line.
export const hasDuplicateSpf = (stored: string | null) => (stored ?? "").split("\n").filter((r) => /^v=spf1(\s|$)/i.test(r)).length > 1;

// One record that allows every sender the separate ones allowed. Null when one of them hands the policy to another domain, which cannot be merged.
export function mergeSpf(stored: string, include: string | null): string | null {
  const terms = stored.split("\n").flatMap((r) => r.trim().split(/\s+/)).filter((term) => term && !/^v=spf1$/i.test(term) && !/^[~\-?+]?all$/i.test(term));
  if (terms.some((term) => /^redirect=/i.test(term))) return null;
  if (include) terms.push(`include:${include}`);
  const seen = new Set<string>();
  const unique = terms.filter((term) => !seen.has(term.toLowerCase()) && seen.add(term.toLowerCase()));
  return ["v=spf1", ...unique, "~all"].join(" ");
}

// Merges the provider include into an existing SPF record instead of proposing a second one.
export function recordsToPublish(domain: string, providerHint: ProviderHint, ownerEmail: string, existingSpf: string | null = null, dkimSelector: string | null = null): PublishRecords {
  const include = SPF_INCLUDE[providerHint];
  let spfValue: string | null = null;
  let spfNote: MessageKey = providerHint === "resend" ? "dns.spf.resend" : "dns.spf.other";
  if (existingSpf && hasDuplicateSpf(existingSpf)) {
    spfValue = mergeSpf(existingSpf, include);
    spfNote = spfValue ? "dns.spf.duplicate" : "dns.spf.duplicateRedirect";
  } else if (include) {
    if (existingSpf && /^v=spf1(\s|$)/i.test(existingSpf)) {
      spfValue = existingSpf.toLowerCase().includes(`include:${include}`)
        ? existingSpf
        : existingSpf.replace(/\s*[~\-?+]all\s*$/i, "").trim() + ` include:${include} ~all`;
      spfNote = "dns.spf.merged";
    } else {
      spfValue = `v=spf1 include:${include} ~all`;
      spfNote = "dns.spf.new";
    }
  }
  const selector = dkimSelector ?? (providerHint === "google" ? "google" : providerHint === "microsoft" ? "selector1" : providerHint === "resend" ? "resend" : "<selector>");
  return {
    spf: { host: domain, value: spfValue, note: spfNote },
    dmarc: { host: `_dmarc.${domain}`, value: `v=DMARC1; p=none; rua=mailto:${ownerEmail}` },
    dkim: {
      host: `${selector}._domainkey.${domain}`,
      note: providerHint === "other" ? "dns.dkim.other" : "dns.dkim.provider",
    },
  };
}
