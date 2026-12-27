import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { getOrgContext } from "./org";
import { rulesSchema, type Rules } from "./segments/rules";
import { readRows } from "./read-rows";

type Client = Awaited<ReturnType<typeof getOrgContext>>["supabase"];
const CAP = 50_000;
const member = z.object({ id: z.uuid(), email: z.string().min(1) });
type Member = z.infer<typeof member>;
type Selection = { status: "ready"; ids: string[]; fingerprint: string }
  | { status: "invalid" | "empty" | "too_large" | "unavailable" };

// Resolve the saved segment once. Display helpers may fall back to empty rules,
// but an invalid filter must never expand into the entire workspace here.
export async function guidedAudience(db: Client, orgId: string, audience: string): Promise<Selection> {
  let rules: Rules | null = null;
  if (audience !== "all") {
    const [kind, id, ...extra] = audience.split(":");
    if (extra.length || !z.uuid().safeParse(id).success) return { status: "invalid" };
    if (kind === "label") {
      rules = { match: "all", conditions: [{ field: "label", op: "has", value: id }] };
    } else if (kind === "segment") {
      const row = await db.from("segments").select("rules").eq("organization_id", orgId).eq("id", id).maybeSingle();
      if (row.error) return { status: "unavailable" };
      const parsed = rulesSchema.safeParse(row.data?.rules);
      if (!parsed.success || !parsed.data.conditions.length) return { status: "invalid" };
      rules = parsed.data;
    } else return { status: "invalid" };
  }

  // A deleted exclusion label would make "not_has" true for every contact.
  const labels = [...new Set(rules?.conditions.filter(c => c.field === "label").map(c => c.value.toLowerCase()))];
  async function labelsExist() {
    if (!labels.length) return true;
    const { data, error } = await db.from("labels").select("id").eq("organization_id", orgId).in("id", labels);
    return !error && data && labels.every(id => data.some(row => row.id === id));
  }
  if (!await labelsExist()) return { status: "invalid" };
  let over = false;
  const { data } = await readRows<Member>(async (from, to, options) => {
    const result = rules
      ? await db.rpc("contacts_search", { p_org: orgId, p_rules: rules, p_extra: null, p_q: null }, options)
        .select("id, email").eq("subscribed", true).order("id").range(from, to)
      : await db.from("contacts").select("id, email", options)
        .eq("organization_id", orgId).eq("subscribed", true).order("id").range(from, to);
    if (!result.error && result.count !== null && result.count > CAP) over = true;
    return result;
  }, CAP);
  if (!data) return { status: over ? "too_large" : "unavailable" };
  if (!await labelsExist()) return { status: "invalid" };
  if (!data.length) return { status: "empty" };
  const seen = new Set<string>();
  const hash = createHash("sha256").update(JSON.stringify([orgId, audience]));
  for (const row of data) {
    if (!member.safeParse(row).success || seen.has(row.id)) return { status: "unavailable" };
    seen.add(row.id);
    hash.update(JSON.stringify([row.id, row.email]));
  }
  return { status: "ready", ids: [...seen], fingerprint: hash.digest("hex") };
}
