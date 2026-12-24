import "server-only";
import { createHmac } from "node:crypto";
import { resolveMx } from "node:dns/promises";
import { z } from "zod";
import { mailEnv } from "@/lib/env";
import { isPublicHostname } from "@/lib/input";
import { checkDomain, checkPortalTxt } from "@/lib/deliverability/dns";

export const planInput = z.strictObject({
  domain: z.string().max(200).refine(raw => isPublicHostname(normalize(raw))),
  names: z.array(z.string().trim().max(50).regex(/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/)).min(1).max(10)
    .refine(names => new Set(names.map(s => s.toLowerCase())).size === names.length),
  selector: z.string().max(40).regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/).optional(),
});

function normalize(domain: string) {
  return domain.trim().toLowerCase().replace(/\.$/, "");
}

async function mxStatus(domain: string): Promise<"pass" | "missing" | "unknown"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      resolveMx(domain),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 4000); }),
    ]);
    return records.some(r => r.exchange && r.exchange !== ".") ? "pass" : "missing";
  } catch (error) {
    return ["ENOTFOUND", "ENODATA"].includes((error as NodeJS.ErrnoException).code ?? "") ? "missing" : "unknown";
  } finally {
    clearTimeout(timer);
  }
}

const previewRates = z.strictObject({
  provider: z.string().trim().min(1).max(64),
  monthly_seat_cents: z.number().int().positive().max(1000000),
  setup_cents: z.number().int().nonnegative().max(1000000),
  currency: z.enum(["USD", "EUR", "HUF"]),
  valid_until: z.iso.datetime(),
});

function costPreview(seats: number) {
  try {
    const rates = previewRates.parse(JSON.parse(process.env.DEMAIL_HOSTING_PREVIEW ?? ""));
    if (Date.parse(rates.valid_until) <= Date.now()) return null;
    const recurring = seats * rates.monthly_seat_cents;
    return { ...rates, seats, recurring_cents: recurring, first_month_cents: recurring + rates.setup_cents };
  } catch {
    return null;
  }
}

// Read-only. A plan must never authorize a purchase or a provider mutation.
export async function planMailboxes(orgId: string, input: z.infer<typeof planInput>, lookup: (pattern: string) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const domain = normalize(input.domain);
  const key = mailEnv().MAILBOX_ENCRYPTION_KEY;
  const token = key ? createHmac("sha256", key).update("demail-mail-domain-v1\0" + orgId + "|" + domain).digest("hex") : null;
  const [proof, mx, signals] = await Promise.all([
    token ? checkPortalTxt(domain, token) : "unconfigured",
    mxStatus(domain),
    checkDomain(domain, "other", input.selector ?? null, true),
  ]);
  const addresses = input.names.map(name => name.toLowerCase() + "@" + domain);
  // Escape ILIKE wildcards. The only other local-part punctuation allowed is dot and hyphen.
  const inventory = await Promise.all(addresses.map(async (address) => {
    const { data, error } = await lookup(address.replaceAll("_", "\\_"));
    return { address, state: error || !data ? "unknown" : data.length ? "configured" : "unconfigured" } as const;
  }));
  const newSeats = inventory.filter(item => item.state === "unconfigured").length;
  const checks = { mx, spf: signals.spf.status, dkim: signals.dkim.status, dmarc: signals.dmarc.status };
  return {
    domain,
    addresses,
    inventory,
    purchase_enabled: false,
    estimate: newSeats && inventory.every(item => item.state !== "unknown") ? costPreview(newSeats) : null,
    ownership: { status: proof, host: "_demail." + domain, value: token ? "demail-verify=" + token : null },
    checks,
    next_action: proof === "unconfigured" ? "contact_operator" : proof === "error" ? "retry_dns"
      : proof !== "found" ? "publish_txt" : Object.values(checks).some(v => v !== "pass") ? "review_dns" : "connect_existing",
    provisioning: "external",
    connect_path: "/app/mailboxes/connect/smtp",
  } as const;
}
