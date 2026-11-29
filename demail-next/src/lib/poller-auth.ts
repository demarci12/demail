import { createHash, timingSafeEqual } from "node:crypto";

// Bearer check against POLLER_TOKEN (at least 32 characters). Without the variable every poller call is refused.
export function pollerAuthorized(request: Request) {
  const secret = process.env.POLLER_TOKEN;
  if (!secret || secret.length < 32) return false;
  const given = createHash("sha256").update(request.headers.get("authorization") ?? "").digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(given, expected);
}
