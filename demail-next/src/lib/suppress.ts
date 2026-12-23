import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { importEmail } from "@/lib/csv";
import { createAdminClient } from "@/lib/supabase/admin";
import { FREE_PROVIDERS } from "@/lib/verify/lists";

export type BlockSource = "manual" | "import" | "unsubscribe";
const DOMAIN = /^(?=.{3,253}$)[\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?(\.[\p{L}\p{N}]([\p{L}\p{N}-]*[\p{L}\p{N}])?)+$/u;

// Reads a pasted list: addresses in any layout ("Anna <anna@x.hu>; bo@y.hu") and whole companies as "@x.hu". Words without an @ are names and are passed over.
export function readBlockList(text: string): { emails: string[]; domains: string[]; shared: string[]; unreadable: string[] } {
  const emails = new Set<string>(), domains = new Set<string>(), shared = new Set<string>(), unreadable = new Set<string>();
  for (const raw of text.split(/[\s,;<>"()[\]|]+/)) {
    const word = raw.replace(/^(mailto:|')/i, "").replace(/[.:']+$/, "").toLowerCase();
    if (!word.includes("@")) continue;
    const email = importEmail(word);
    const domain = word.startsWith("@") && DOMAIN.test(word.slice(1)) ? word.slice(1) : "";
    if (email) emails.add(email);
    else if (!domain) unreadable.add(word);
    else (FREE_PROVIDERS.has(domain) ? shared : domains).add(domain);
  }
  return { emails: [...emails], domains: [...domains], shared: [...shared], unreadable: [...unreadable] };
}

// Blocks addresses for good. Contacts already here are unsubscribed too, and a temporary block becomes a lasting one.
export async function blockAddresses(supabase: SupabaseClient<Database>, orgId: string, emails: string[], { reason, source }: { reason: string | null; source: BlockSource }): Promise<{ blocked: number; failed: boolean }> {
  let blocked = 0;
  const failed = () => ({ blocked, failed: true });
  for (let i = 0; i < emails.length; i += 100) {
    const slice = emails.slice(i, i + 100);
    const { data: present, error } = await supabase.from("suppressed_recipients").select("email").eq("organization_id", orgId).in("email", slice);
    if (error) return failed();
    const known = new Set((present ?? []).map((r) => r.email));
    const missing = slice.filter((e) => !known.has(e)).map((email) => ({ organization_id: orgId, email, source, reason }));
    if (missing.length) {
      const { error: insertError } = await supabase.from("suppressed_recipients").insert(missing);
      // Someone may have been blocked a moment ago; then each address is tried by itself.
      if (insertError?.code === "23505") {
        for (const one of missing) {
          const { error: oneError } = await supabase.from("suppressed_recipients").insert(one);
          if (oneError && oneError.code !== "23505") return failed();
        }
      } else if (insertError) return failed();
    }
    if (known.size) {
      // Members may add blocks but not change them, so lengthening one runs with the service role, inside this workspace only.
      const old = [...known];
      const lasting = await createAdminClient().from("suppressed_recipients").update({ expires_at: null }).eq("organization_id", orgId).in("email", old).not("expires_at", "is", null);
      const off = await supabase.from("contacts").update({ subscribed: false }).eq("organization_id", orgId).in("email", old);
      if (lasting.error || off.error) return failed();
    }
    blocked += slice.length;
  }
  return { blocked, failed: false };
}

export type ActiveBlock = { kind: "address"; source: string } | { kind: "domain"; domain: string };
// Why campaigns skip this address right now, if they do. The domain comes first: removing the address alone would change nothing.
export async function findBlock(supabase: SupabaseClient<Database>, orgId: string, email: string): Promise<ActiveBlock | null> {
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  const [{ data: domains }, { data: rows }] = await Promise.all([
    supabase.from("suppressed_domains").select("domain").eq("organization_id", orgId).eq("domain", domain).limit(1),
    supabase.from("suppressed_recipients").select("source, expires_at").eq("organization_id", orgId).ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(5),
  ]);
  if (domains?.length) return { kind: "domain", domain };
  const active = (rows ?? []).find((r) => !r.expires_at || new Date(r.expires_at) > new Date());
  return active ? { kind: "address", source: active.source } : null;
}
