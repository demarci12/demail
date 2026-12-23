import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

// IP-based rate limiting for public tools using a Supabase table as a lightweight bucket store.
// Bucket key: SHA-256 of (tool, ip prefix, UTC hour) -- no raw IP stored.
// Limit: 20 requests per tool per hour per /24 prefix.

const MAX_PER_HOUR = 20;

function bucketKey(tool: string, ip: string | null): string {
  const hour = new Date().toISOString().slice(0, 13); // "2026-01-01T12"
  const prefix = (ip ?? "unknown").split(".").slice(0, 3).join(".");
  return createHash("sha256").update(`tool:${tool}:${prefix}:${hour}`).digest("hex").slice(0, 32);
}

type BucketRow = { bucket: string; count: number; window_start: string };

// Returns true when the caller is within the rate limit and the count has been incremented.
export async function checkToolRateLimit(tool: string, ip: string | null): Promise<boolean> {
  const admin = createAdminClient();
  const bucket = bucketKey(tool, ip);
  const windowStart = new Date().toISOString().slice(0, 14) + "00:00Z";

  const { data: row } = await admin
    .from("tool_rate_buckets")
    .select("bucket, count, window_start")
    .eq("bucket", bucket)
    .maybeSingle();

  const r = row as BucketRow | null;

  if (!r || r.window_start < windowStart) {
    // New window: insert or reset.
    await admin
      .from("tool_rate_buckets")
      .upsert({ bucket, count: 1, window_start: windowStart }, { onConflict: "bucket" });
    return true;
  }

  if (r.count >= MAX_PER_HOUR) return false;

  await admin
    .from("tool_rate_buckets")
    .update({ count: r.count + 1 })
    .eq("bucket", bucket);
  return true;
}
