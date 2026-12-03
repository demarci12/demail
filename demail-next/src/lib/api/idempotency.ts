import { createHash } from "node:crypto";
import { ApiError } from "./errors";

export type IdemRecord = { request_hash: string; status: number; body: unknown };
export type IdemStore = {
  get(keyId: string, idemKey: string): Promise<IdemRecord | null>;
  put(keyId: string, idemKey: string, rec: IdemRecord): Promise<void>;
};
export type ApiResult = { status: number; body?: unknown };

export const requestHash = (method: string, path: string, body: string) => createHash("sha256").update(`${method}\n${path}\n${body}`).digest("hex");

export function canonicalJson(input: unknown): string {
  return JSON.stringify(input, (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
}

export function parseIdempotencyKey(raw: string | null): string | null {
  if (raw === null) return null;
  if (!/^[\x21-\x7e]{1,128}$/.test(raw)) throw new ApiError(400, "invalid_request", "Idempotency-Key must be 1 to 128 printable characters with no spaces.");
  return raw;
}

// Same key and same request replays the stored answer; the same key with a different request is refused. Server errors are not stored, so they can be retried.
export async function withIdempotency(
  store: IdemStore,
  keyId: string,
  idemKey: string | null,
  hash: string,
  run: () => Promise<ApiResult>,
  previousHash?: string,
): Promise<ApiResult & { replayed: boolean }> {
  if (!idemKey) return { ...(await run()), replayed: false };
  const prior = await store.get(keyId, idemKey);
  if (prior) {
    if (prior.request_hash !== hash && prior.request_hash !== previousHash) throw new ApiError(422, "idempotency_key_reused", "This Idempotency-Key was already used with a different request.");
    return { status: prior.status, body: prior.body ?? undefined, replayed: true };
  }
  const result = await run();
  if (result.status < 500) await store.put(keyId, idemKey, { request_hash: hash, status: result.status, body: result.body ?? null });
  return { ...result, replayed: false };
}
