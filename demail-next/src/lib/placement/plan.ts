import type { Esp } from "@/lib/send/esp";

export const MAX_SEEDS = 10;
export const COOLDOWN_MS = 60 * 60_000;
// How long syncs keep looking for a test email before it counts as not found.
export const WATCH_MS = 48 * 3_600_000;

type Box = { id: string; provider: string; status: string };

// Mailboxes Demail can read back: Google, Microsoft, and SMTP mailboxes with an IMAP server.
export function seedsFor<T extends Box>(mailboxes: T[], senderId: string, imapIds: ReadonlySet<string>): T[] {
  return mailboxes.filter((m) => m.id !== senderId && m.status === "active" && (m.provider === "google" || m.provider === "microsoft" || (m.provider === "smtp" && imapIds.has(m.id))));
}

// Takes one mailbox per provider in turn, so a capped test still covers every provider.
export function pickSeeds<T extends { esp: Esp }>(seeds: T[]): T[] {
  const groups = (["google", "microsoft", "other"] as const).map((esp) => seeds.filter((s) => s.esp === esp));
  const out: T[] = [];
  for (let i = 0; out.length < Math.min(MAX_SEEDS, seeds.length); i++) for (const g of groups) if (g[i] && out.length < MAX_SEEDS) out.push(g[i]);
  return out;
}
