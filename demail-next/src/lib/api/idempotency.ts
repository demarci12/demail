import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "./errors";

export type IdemRecord = { request_hash: string; status: number; body: unknown };
export type IdemStore = {
  get(keyId: string, idemKey: string): Promise<(IdemRecord & { claim_token: string | null }) | null>;
  claim(keyId: string, idemKey: string, hash: string, token: string): Promise<boolean>;
  complete(keyId: string, idemKey: string, token: string, rec: IdemRecord): Promise<void>;
  release(keyId: string, idemKey: string, token: string): Promise<void>;
};
export type ApiResult = { status: number; body?: unknown };

export const requestHash = (method: string, path: string, body: string) => createHash("sha256").update(`${method}\n${path}\n${body}`).digest("hex");

export function canonicalJson(input: unknown): string {
  return JSON.stringify(input, (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

export function parseIdempotencyKey(raw: string | null): string | null {
  if (raw === null) return null;
  if (!/^[\x21-\x7e]{1,128}$/.test(raw)) throw new ApiError(400, "invalid_request", "Idempotency-Key must be 1 to 128 printable characters with no spaces.");
  return raw;
}

export const pendingIdempotency = {
  status: 409,
  body: { error: { code: "conflict", message: "This operation is processing or its outcome needs verification." } },
};

// Persist the claim before an operation can have side effects.
export async function withIdempotency(
  store: IdemStore,
  keyId: string,
  idemKey: string | null,
  hash: string,
  run: () => Promise<ApiResult>,
  previousHash?: string,
): Promise<ApiResult & { replayed: boolean }> {
  if (!idemKey) return { ...(await run()), replayed: false };
  const token = randomUUID();
  if (!await store.claim(keyId, idemKey, hash, token)) {
    const prior = await store.get(keyId, idemKey);
    if (!prior) throw new ApiError(409, "conflict", "This operation is changing state. Retry with the same key.");
    if (prior.request_hash !== hash && prior.request_hash !== previousHash) {
      throw new ApiError(422, "idempotency_key_reused", "This Idempotency-Key was already used with a different request.");
    }
    if (prior.claim_token) throw new ApiError(409, "conflict", pendingIdempotency.body.error.message);
    return { status: prior.status, body: prior.body ?? undefined, replayed: true };
  }

  let result: ApiResult;
  try {
    result = await run();
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) await store.release(keyId, idemKey, token);
    throw error;
  }
  if (result.status < 500) {
    await store.complete(keyId, idemKey, token, { request_hash: hash, status: result.status, body: result.body ?? null });
  }
  return { ...result, replayed: false };
}
