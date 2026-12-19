import "server-only";
import { resolveMx } from "node:dns/promises";
import { isPublicHostname } from "@/lib/input";
import { hostFromDomain, hostFromServer, type MailHost } from "./providers";

const TIMEOUT_MS = 4000;
const PARALLEL = 20;

async function detect(domain: string): Promise<MailHost | null> {
  const known = hostFromDomain(domain);
  if (known || !isPublicHostname(domain)) return known;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const mx = await Promise.race([resolveMx(domain), new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("dns timeout")), TIMEOUT_MS)))]);
    for (const record of mx.sort((a, b) => a.priority - b.priority)) {
      const host = hostFromServer(record.exchange);
      if (host) return host;
    }
  } catch {
    // An unanswered lookup leaves the domain unknown; the row then asks for its servers.
  } finally {
    clearTimeout(timer);
  }
  return null;
}

// Looks each domain up once, a bounded number at a time.
export async function detectMailHosts(domains: string[]): Promise<Record<string, MailHost>> {
  const unique = [...new Set(domains)];
  const found: [string, MailHost][] = [];
  for (let i = 0; i < unique.length; i += PARALLEL) {
    const part = unique.slice(i, i + PARALLEL);
    const hosts = await Promise.all(part.map(detect));
    part.forEach((domain, index) => {
      const host = hosts[index];
      if (host) found.push([domain, host]);
    });
  }
  return Object.fromEntries(found);
}
