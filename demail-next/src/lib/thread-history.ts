import { decodeCursor, encodeCursor } from "./api/pagination";
import type { getOrgContext } from "./org";

const PAGE = 50;
type Client = Awaited<ReturnType<typeof getOrgContext>>["supabase"];

// Read newest first so a server row cap cannot silently hide recent replies.
export async function threadHistory(db: Client, orgId: string, threadId: string, before?: string) {
  let query = db.from("thread_messages")
    .select("id, direction, kind, from_email, from_name, body_text, sent_at", { count: "exact" })
    .eq("organization_id", orgId).eq("thread_id", threadId)
    .order("sent_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE);
  if (before !== undefined) {
    try {
      const { t, id } = decodeCursor(before);
      query = query.or(`sent_at.lt.${t},and(sent_at.eq.${t},id.lt.${id})`);
    } catch {
      return null;
    }
  }
  const { data, error, count } = await query;
  if (error || !data?.length || count === null || data.length !== Math.min(PAGE, count)) return null;
  const oldest = data[data.length - 1];
  return {
    count, list: data.reverse(),
    older: count > PAGE ? encodeCursor({ t: oldest.sent_at, id: oldest.id }) : null,
  };
}
