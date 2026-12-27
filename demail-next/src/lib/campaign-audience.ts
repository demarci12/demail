import { z } from "zod";

const count = z.int().nonnegative();
const summary = z.tuple([z.object({ enrolled: count, active: count, blocked_active: count })]);

// Both the detailed review and the aggregate RPC use campaign_blocked_enrollments.
export function audienceCounts(active: number, blocked: number) {
  if (!Number.isSafeInteger(active) || !Number.isSafeInteger(blocked) || blocked < 0 || blocked > active) return null;
  const eligible = active - blocked;
  const state = !active ? "no_active_contacts" : !eligible ? "all_blocked" : blocked ? "partially_blocked" : "clear";
  return { active, blocked, eligible, state } as const;
}

export function audienceSummary(data: unknown) {
  const result = summary.safeParse(data);
  if (!result.success) return null;
  const [{ enrolled, active, blocked_active }] = result.data;
  const counts = audienceCounts(active, blocked_active);
  return counts && active <= enrolled ? { ...counts, enrolled } : null;
}

const examples = z.array(z.object({
  contact_id: z.string().min(1), email: z.string().min(1), reason: z.string().min(1), total: count,
})).max(20);

export function audienceReview(active: number, data: unknown) {
  const parsed = examples.safeParse(data);
  if (!parsed.success) return null;
  const rows = parsed.data;
  const total = rows[0]?.total ?? 0;
  if (rows.length !== Math.min(total, 20) || rows.some(r => r.total !== total) ||
      new Set(rows.map(r => r.contact_id)).size !== rows.length) return null;
  const counts = audienceCounts(active, total);
  return counts && { ...counts, rows };
}
