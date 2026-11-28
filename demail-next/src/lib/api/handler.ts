import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, newRequestId } from "./errors";
import { parseIdempotencyKey, requestHash, withIdempotency, type ApiResult, type IdemStore } from "./idempotency";
import { bearerToken, hasScope, hashesEqual, parseKey, type Scope } from "./keys";
import { scopedDb, type ScopedDb } from "./scope";

export type ApiCtx = { orgId: string; keyId: string; requestId: string; db: ScopedDb; url: URL; body: unknown };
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
      const { data } = await client.from("api_idempotency").select("request_hash, status, body").eq("key_id", keyId).eq("idem_key", idemKey).maybeSingle();
      return data ?? null;
    },
    async put(keyId, idemKey, rec) {
      await client.from("api_idempotency").upsert({ key_id: keyId, idem_key: idemKey, ...rec }, { onConflict: "key_id,idem_key", ignoreDuplicates: true });
    },
  };
}

// A key writes only while the member who made it still holds a writing role, so demoting someone to viewer silences their keys.
async function requireWritingCreator(client: SupabaseClient, orgId: string, creator: string | null) {
  const { data } = creator ? await client.from("organization_members").select("role").eq("organization_id", orgId).eq("user_id", creator).maybeSingle() : { data: null };
  if (!data || data.role === "viewer") throw new ApiError(403, "forbidden", "The member who created this key can no longer write.");
}

// Resolves the key to its workspace, checks scope and the per-key rate bucket. Every failure is a stable ApiError.
export async function withApiKey(request: Request, scope: Scope, client: SupabaseClient = loose()) {
  const parsed = parseKey(bearerToken(request.headers.get("authorization")) ?? "");
  const unauthorized = () => new ApiError(401, "unauthorized", "Send a valid API key as Authorization: Bearer <key>.", { "www-authenticate": "Bearer" });
  if (!parsed) throw unauthorized();
  const { data: row } = await client.from("api_keys").select("id, organization_id, secret_hash, scopes, revoked_at, created_by").eq("prefix", parsed.prefix).maybeSingle();
  const ok = hashesEqual(parsed.hash, row?.secret_hash ?? NO_KEY);
  if (!row || !ok || row.revoked_at) throw unauthorized();
  if (!hasScope(row.scopes as string[], scope)) throw new ApiError(403, "forbidden", `This key lacks the ${scope} scope.`);
  if (scope.endsWith(":write")) await requireWritingCreator(client, row.organization_id as string, row.created_by as string | null);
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
  return { orgId: row.organization_id as string, keyId: row.id as string, rate: { limit, remaining: Math.max(limit - (hits as number), 0) } };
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

// Wraps a route: request id, key auth, JSON body, Idempotency-Key on POST and PATCH, and one error shape.
export function api(scope: Scope, fn: (ctx: ApiCtx, params: Params) => Promise<ApiResult>) {
  return async (request: Request, route: { params: Promise<Params> }): Promise<Response> => {
    const requestId = newRequestId();
    try {
      const client = loose();
      const auth = await withApiKey(request, scope, client);
      const url = new URL(request.url);
      let rawBody = "";
      let body: unknown;
      const writes = request.method === "POST" || request.method === "PATCH";
      if (writes) {
        rawBody = await request.text();
        if (rawBody.length > MAX_BODY) throw new ApiError(400, "invalid_request", "The body is too large.");
        if (rawBody) {
          try {
            body = JSON.parse(rawBody);
          } catch {
            throw new ApiError(400, "invalid_request", "The body must be valid JSON.");
          }
        }
      }
      const params = await route.params;
      const ctx: ApiCtx = { orgId: auth.orgId, keyId: auth.keyId, requestId, db: scopedDb(client, auth.orgId), url, body };
      const idem = writes ? parseIdempotencyKey(request.headers.get("idempotency-key")) : null;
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
