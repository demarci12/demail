import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, newRequestId } from "./errors";
import { canonicalJson, pendingIdempotency, parseIdempotencyKey, requestHash, withIdempotency, type ApiResult, type IdemStore } from "./idempotency";
import { bearerToken, hasScope, hashesEqual, parseKey, type Scope } from "./keys";
import { scopedDb, type ScopedDb } from "./scope";

export type ApiCtx = { orgId: string; keyId: string; requestId: string; scopes: readonly string[]; db: ScopedDb; url: URL; body: unknown; runWrite: (scope: Scope, key: string, operation: string, input: unknown, run: () => Promise<ApiResult>) => Promise<ApiResult> };
type Params = Record<string, string>;
const MAX_BODY = 100_000;
const NO_KEY = "0".repeat(64);

const loose = () => createAdminClient() as unknown as SupabaseClient;

function rateLimit(): number {
  const n = Number(process.env.API_RATE_LIMIT_PER_MINUTE);
  return Number.isInteger(n) && n >= 1 ? n : 120;
}

function idemStore(client: SupabaseClient): IdemStore {
  return {
    async get(keyId, idemKey) {
      const { data, error } = await client.from("api_idempotency").select("request_hash, status, body, claim_token")
        .eq("key_id", keyId).eq("idem_key", idemKey).maybeSingle();
      if (error) dbFail(error);
      return data ?? null;
    },
    async claim(keyId, idemKey, hash, token) {
      const { data, error } = await client.from("api_idempotency").upsert({
        key_id: keyId, idem_key: idemKey, request_hash: hash, claim_token: token, ...pendingIdempotency,
      }, { onConflict: "key_id,idem_key", ignoreDuplicates: true }).select("key_id").maybeSingle();
      if (error) dbFail(error);
      return Boolean(data);
    },
    async complete(keyId, idemKey, token, rec) {
      const { data, error } = await client.from("api_idempotency").update({ ...rec, claim_token: null })
        .eq("key_id", keyId).eq("idem_key", idemKey).eq("claim_token", token).select("key_id").single();
      if (error || !data) dbFail(error);
    },
    async release(keyId, idemKey, token) {
      const { error } = await client.from("api_idempotency").delete()
        .eq("key_id", keyId).eq("idem_key", idemKey).eq("claim_token", token);
      if (error) dbFail(error);
    },
  };
}

// A key lives as long as its creator's place in the workspace: removing someone stops their keys, and making them a viewer leaves only reading.
// Agency staff count with the role they hold in the agency, as in has_org_role.
async function requireCreator(client: SupabaseClient, orgId: string, creator: string | null, write: boolean) {
  const roleIn = async (org: string) => {
    const { data, error } = await client.from("organization_members").select("role").eq("organization_id", org).eq("user_id", creator).maybeSingle();
    if (error) dbFail(error);
    return data?.role as string | undefined;
  };
  const enough = (role: string | undefined) => role !== undefined && (!write || role !== "viewer");
  if (creator) {
    if (enough(await roleIn(orgId))) return;
    const { data: org, error } = await client.from("organizations").select("agency_id").eq("id", orgId).maybeSingle();
    if (error) dbFail(error);
    if (org?.agency_id && enough(await roleIn(org.agency_id as string))) return;
  }
  throw new ApiError(403, "forbidden", write ? "The member who created this key can no longer write." : "The member who created this key has left the workspace.");
}

// Resolves the key to its workspace, checks scope and the per-key rate bucket. Every failure is a stable ApiError.
export async function withApiKey(request: Request, scope: Scope | null, client?: SupabaseClient) {
  const parsed = parseKey(bearerToken(request.headers.get("authorization")) ?? "");
  const unauthorized = () => new ApiError(401, "unauthorized", "Send a valid API key as Authorization: Bearer <key>.", { "www-authenticate": "Bearer" });
  if (!parsed) throw unauthorized();
  client ??= loose();
  const { data: row } = await client.from("api_keys").select("id, organization_id, secret_hash, scopes, revoked_at, created_by").eq("prefix", parsed.prefix).maybeSingle();
  const ok = hashesEqual(parsed.hash, row?.secret_hash ?? NO_KEY);
  if (!row || !ok || row.revoked_at) throw unauthorized();
  if (scope && !hasScope(row.scopes as string[], scope)) throw new ApiError(403, "forbidden", `This key lacks the ${scope} scope.`);
  await requireCreator(client, row.organization_id as string, row.created_by as string | null, scope?.endsWith(":write") ?? false);
  const { data: hits, error } = await client.rpc("api_rate_hit", { p_key: row.id });
  if (error) throw new ApiError(500, "internal", "The request could not be processed.");
  const limit = rateLimit();
  if ((hits as number) > limit) {
    throw new ApiError(429, "rate_limited", "Too many requests. Retry after the time in Retry-After.", {
      "retry-after": String(60 - new Date().getUTCSeconds()),
      "x-ratelimit-limit": String(limit),
      "x-ratelimit-remaining": "0",
    });
  }
  return { client, orgId: row.organization_id as string, keyId: row.id as string, scopes: row.scopes as string[], creator: row.created_by as string | null, rate: { limit, remaining: Math.max(limit - (hits as number), 0) } };
}

export function parseBody<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new ApiError(400, "invalid_request", `${i.path.join(".") || "body"}: ${i.message}`);
  }
  return r.data;
}

export function parseQuery<S extends z.ZodType>(schema: S, url: URL): z.infer<S> {
  return parseBody(schema, Object.fromEntries(url.searchParams));
}

async function readJsonBody(request: Request): Promise<string> {
  const tooLarge = () => new ApiError(400, "invalid_request", "The body is too large.");
  const length = request.headers.get("content-length");
  if (length !== null && Number(length) > MAX_BODY) throw tooLarge();
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_BODY) {
        void reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

// Wraps a route: request id, key auth, JSON body, Idempotency-Key on POST and PATCH, and one error shape.
export function api(scope: Scope | null, fn: (ctx: ApiCtx, params: Params) => Promise<ApiResult>, options?: { rpcPost?: true; preview?: true }) {
  return async (request: Request, route: { params: Promise<Params> }): Promise<Response> => {
    const requestId = newRequestId();
    try {
      const auth = await withApiKey(request, scope);
      const { client } = auth;
      const url = new URL(request.url);
      let rawBody = "";
      let body: unknown;
      const acceptsBody = request.method === "POST" || request.method === "PATCH";
      if (acceptsBody) {
        rawBody = await readJsonBody(request);
        if (rawBody) {
          try {
            body = JSON.parse(rawBody);
          } catch {
            if (options?.rpcPost) {
              return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, {
                status: 400,
                headers: { "x-request-id": requestId },
              });
            }
            throw new ApiError(400, "invalid_request", "The body must be valid JSON.");
          }
        }
      }
      const params = await route.params;
      const ctx: ApiCtx = { orgId: auth.orgId, keyId: auth.keyId, requestId, scopes: auth.scopes, db: scopedDb(client, auth.orgId), url, body,
        runWrite: async (needed, key, operation, input, run) => {
          if (!needed.endsWith(":write") || !hasScope(auth.scopes, needed)) throw new ApiError(403, "forbidden", `This key lacks the ${needed} scope.`);
          await requireCreator(client, auth.orgId, auth.creator, true);
          const hash = requestHash("MCP", operation, canonicalJson(input));
          const previousHash = requestHash("MCP", operation, JSON.stringify(input));
          return withIdempotency(idemStore(client), auth.keyId, parseIdempotencyKey(key), hash, run, previousHash);
        },
      };
      const idem = acceptsBody && !options?.rpcPost && !options?.preview ? parseIdempotencyKey(request.headers.get("idempotency-key")) : null;
      const result = await withIdempotency(idemStore(client), auth.keyId, idem, requestHash(request.method, url.pathname + url.search, rawBody), () => fn(ctx, params));
      const headers: Record<string, string> = {
        "x-request-id": requestId,
        "x-ratelimit-limit": String(auth.rate.limit),
        "x-ratelimit-remaining": String(auth.rate.remaining),
      };
      if (result.replayed) headers["idempotent-replay"] = "true";
      return result.body === undefined ? new Response(null, { status: result.status, headers }) : Response.json(result.body, { status: result.status, headers });
    } catch (e) {
      if (e instanceof ApiError) return errorResponse(e, requestId);
      console.error("API request failed", e instanceof Error ? e.name : "unknown error");
      return errorResponse(new ApiError(500, "internal", "The request could not be processed."), requestId);
    }
  };
}

export const ok = (body: unknown, status = 200): ApiResult => ({ status, body });
export function notFound(what: string): never {
  throw new ApiError(404, "not_found", `${what} not found.`);
}
// Maps a database error to a stable ApiError without echoing its text.
export function dbFail(error: { code?: string } | null, conflictMessage = "That record already exists."): never {
  if (error?.code === "23505") throw new ApiError(409, "conflict", conflictMessage);
  throw new ApiError(500, "internal", "The request could not be processed.");
}
