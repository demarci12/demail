import { describe, expect, test } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError, errorBody, errorResponse } from "@/lib/api/errors";
import { withApiKey } from "@/lib/api/handler";
import { withIdempotency, parseIdempotencyKey, requestHash, type IdemRecord, type IdemStore } from "@/lib/api/idempotency";
import { bearerToken, generateKey, hasScope, hashesEqual, hashSecret, parseKey } from "@/lib/api/keys";
import { decodeCursor, encodeCursor, pageOf, parseLimit } from "@/lib/api/pagination";
import { scopedDb } from "@/lib/api/scope";

const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";

describe("keys", () => {
  test("a generated key parses back to its prefix and hash, and the hash is not the secret", () => {
    const k = generateKey();
    expect(k.token).toMatch(/^dml_[A-Za-z0-9]{8}_[A-Za-z0-9_-]{43}$/);
    expect(parseKey(k.token)).toEqual({ prefix: k.prefix, hash: k.hash });
    expect(k.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(k.token).not.toContain(k.hash);
    expect(hashSecret("a")).not.toBe(hashSecret("b"));
  });
  test("malformed keys and headers are refused", () => {
    expect(parseKey("dml_short_x")).toBeNull();
    expect(parseKey("")).toBeNull();
    expect(bearerToken("Basic abc")).toBeNull();
    expect(bearerToken("Bearer abc")).toBe("abc");
  });
  test("hash comparison", () => {
    expect(hashesEqual(hashSecret("x"), hashSecret("x"))).toBe(true);
    expect(hashesEqual(hashSecret("x"), hashSecret("y"))).toBe(false);
    expect(hashesEqual("ab", "abc")).toBe(false);
  });
  test("a write scope includes the read, never the other way", () => {
    expect(hasScope(["contacts:write"], "contacts:read")).toBe(true);
    expect(hasScope(["contacts:read"], "contacts:write")).toBe(false);
    expect(hasScope(["labels:write"], "contacts:read")).toBe(false);
  });
});

describe("withApiKey", () => {
  const key = generateKey();
  const row = { id: ID, organization_id: ORG, secret_hash: key.hash, scopes: ["contacts:read"], revoked_at: null as string | null, created_by: ID };
  const AGENCY = "00000000-0000-4000-8000-0000000000aa";
  // `role` is the creator's own place in the workspace, `agencyRole` their place in the agency that runs it.
  const fake = (r: typeof row | null, hits = 1, role: string | null = "member", agencyRole: string | null = null) =>
    ({
      from: (table: string) => ({ select: () => ({ eq: (_c: string, org: string) => ({
        maybeSingle: async () => ({ data: table === "organizations" ? { agency_id: agencyRole ? AGENCY : null } : r }),
        eq: () => ({ maybeSingle: async () => { const held = org === AGENCY ? agencyRole : role; return { data: held ? { role: held } : null }; } }),
      }) }) }),
      rpc: async () => ({ data: hits, error: null }),
    }) as unknown as SupabaseClient;
  const req = (token: string) => new Request("http://x/api/v1/contacts", { headers: { authorization: `Bearer ${token}` } });

  test("resolves the workspace of the key", async () => {
    const r = await withApiKey(req(key.token), "contacts:read", fake(row));
    expect(r.orgId).toBe(ORG);
  });
  test("wrong secret, unknown key and revoked key are all 401", async () => {
    const other = generateKey();
    const wrong = `${key.prefix}_${other.token.split("_").slice(2).join("_")}`;
    for (const [token, r] of [[wrong, row], [key.token, null], [key.token, { ...row, revoked_at: "2026-01-01T00:00:00Z" }]] as const) {
      await expect(withApiKey(req(token), "contacts:read", fake(r))).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    }
  });
  test("a write key whose creator became a viewer is 403", async () => {
    const w = { ...row, scopes: ["contacts:write"] };
    await expect(withApiKey(req(key.token), "contacts:write", fake(w, 1, "viewer"))).rejects.toMatchObject({ status: 403 });
    await expect(withApiKey(req(key.token), "contacts:write", fake(w, 1, "member"))).resolves.toMatchObject({ orgId: ORG });
  });
  test("a key stops when its creator leaves, also for reading; a viewer's key still reads", async () => {
    const read = (r: typeof row, role: string | null, agencyRole: string | null = null) => withApiKey(req(key.token), "contacts:read", fake(r, 1, role, agencyRole));
    await expect(read(row, null)).rejects.toMatchObject({ status: 403, code: "forbidden" });
    await expect(read({ ...row, created_by: null as unknown as string }, "owner")).rejects.toMatchObject({ status: 403 });
    await expect(read(row, "viewer")).resolves.toMatchObject({ orgId: ORG });
    // The assistant connection opens without one fixed permission, so it is checked as well.
    await expect(withApiKey(req(key.token), null, fake(row, 1, null))).rejects.toMatchObject({ status: 403 });
  });
  test("agency staff keep the role they hold in the agency", async () => {
    const w = { ...row, scopes: ["contacts:write"] };
    await expect(withApiKey(req(key.token), "contacts:write", fake(w, 1, null, "admin"))).resolves.toMatchObject({ orgId: ORG });
    await expect(withApiKey(req(key.token), "contacts:write", fake(w, 1, null, "viewer"))).rejects.toMatchObject({ status: 403 });
    await expect(withApiKey(req(key.token), "contacts:read", fake(row, 1, null, "viewer"))).resolves.toMatchObject({ orgId: ORG });
  });
  test("a missing scope is 403 and the rate limit is 429", async () => {
    await expect(withApiKey(req(key.token), "contacts:write", fake(row))).rejects.toMatchObject({ status: 403, code: "forbidden" });
    await expect(withApiKey(req(key.token), "contacts:read", fake(row, 100000))).rejects.toMatchObject({ status: 429, code: "rate_limited" });
  });
});

describe("pagination", () => {
  const c = { t: "2026-01-02T03:04:05.123456+00:00", id: ID };
  test("cursor round trip", () => expect(decodeCursor(encodeCursor(c))).toEqual(c));
  test("invalid cursors are 400 invalid_cursor", () => {
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
    for (const bad of ["", "!!!", "e30", b64(["x", ID]), b64([c.t, "not-a-uuid"]), b64([c.t, `${ID},or=(1)`]), b64({ a: 1 }), "a".repeat(300)]) {
      let err: unknown;
      try {
        decodeCursor(bad);
      } catch (e) {
        err = e;
      }
      expect(err).toMatchObject({ status: 400, code: "invalid_cursor" });
    }
  });
  test("limits", () => {
    expect(parseLimit(null)).toBe(50);
    expect(parseLimit("200")).toBe(200);
    for (const bad of ["0", "201", "-1", "1.5", "abc", ""]) expect(() => parseLimit(bad)).toThrowError(/limit/);
  });
  test("pageOf trims the extra row and sets next_cursor", () => {
    const rows = [1, 2, 3].map((i) => ({ id: ID, created_at: `2026-01-0${i}T00:00:00+00:00` }));
    const p = pageOf(rows, 2);
    expect(p.data).toHaveLength(2);
    expect(p.pagination.has_more).toBe(true);
    expect(decodeCursor(p.pagination.next_cursor!).t).toBe(rows[1].created_at);
    expect(pageOf(rows.slice(0, 2), 2).pagination).toEqual({ limit: 2, has_more: false, next_cursor: null });
  });
});

describe("error shape", () => {
  test("body and response", async () => {
    expect(errorBody("not_found", "Gone.", "req_1")).toEqual({ error: { code: "not_found", message: "Gone.", request_id: "req_1" } });
    const res = errorResponse(new ApiError(404, "not_found", "Gone."), "req_1");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-request-id")).toBe("req_1");
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "Gone.", request_id: "req_1" } });
  });
});

describe("idempotency", () => {
  const memory = () => {
    const map = new Map<string, IdemRecord & { claim_token: string | null }>();
    const store: IdemStore = {
      get: async (k, i) => map.get(k + "/" + i) ?? null,
      claim: async (k, i, hash, token) => {
        const key = k + "/" + i;
        if (map.has(key)) return false;
        map.set(key, { request_hash: hash, status: 409, body: null, claim_token: token });
        return true;
      },
      complete: async (k, i, token, rec) => {
        const key = k + "/" + i;
        if (map.get(key)?.claim_token === token) map.set(key, { ...rec, claim_token: null });
      },
      release: async (k, i, token) => {
        const key = k + "/" + i;
        if (map.get(key)?.claim_token === token) map.delete(key);
      },
    };
    return { ...store, map };
  };
  test("a retry replays the first answer without running again", async () => {
    const store = memory();
    let runs = 0;
    const h = requestHash("POST", "/api/v1/contacts", '{"a":1}');
    const run = async () => ({ status: 201, body: { n: ++runs } });
    const first = await withIdempotency(store, ID, "k1", h, run);
    const second = await withIdempotency(store, ID, "k1", h, run);
    expect(runs).toBe(1);
    expect(second).toMatchObject({ status: 201, body: { n: 1 }, replayed: true });
    expect(first.replayed).toBe(false);
  });
  test("the same key with another body is 422", async () => {
    const store = memory();
    await withIdempotency(store, ID, "k1", requestHash("POST", "/p", "a"), async () => ({ status: 201 }));
    await expect(withIdempotency(store, ID, "k1", requestHash("POST", "/p", "b"), async () => ({ status: 201 }))).rejects.toMatchObject({ status: 422, code: "idempotency_key_reused" });
  });
  test("uncertain outcomes retain their claim and a request without a key uses no storage", async () => {
    const store = memory();
    await withIdempotency(store, ID, "k2", "h", async () => ({ status: 500 }));
    await withIdempotency(store, ID, null, "h", async () => ({ status: 201 }));
    expect(store.map.size).toBe(1);
    await expect(withIdempotency(store, ID, "k2", "h", async () => ({ status: 201 }))).rejects.toMatchObject({ status: 409 });
  });
  test("header validation", () => {
    expect(parseIdempotencyKey(null)).toBeNull();
    expect(parseIdempotencyKey("abc-123")).toBe("abc-123");
    expect(() => parseIdempotencyKey("has space")).toThrowError(ApiError);
    expect(() => parseIdempotencyKey("a".repeat(129))).toThrowError(ApiError);
  });
});

describe("scopedDb", () => {
  test("every statement is pinned to the workspace and a body cannot choose another", () => {
    const calls: string[] = [];
    const chain = (name: string) => {
      const o: Record<string, unknown> = {};
      o.eq = (c: string, v: string) => (calls.push(`${name}:eq:${c}=${v}`), o);
      return o;
    };
    const client = {
      from: (t: string) => ({
        select: () => chain(`select ${t}`),
        insert: (row: Record<string, unknown>) => (calls.push(`insert ${t}:org=${row.organization_id}`), chain("insert")),
        update: (row: Record<string, unknown>) => (calls.push(`update ${t}:hasOrg=${"organization_id" in row}`), chain(`update ${t}`)),
        delete: () => chain(`delete ${t}`),
      }),
    } as unknown as SupabaseClient;
    const db = scopedDb(client, ORG);
    db.select("contacts", "id");
    db.insert("contacts", { email: "a@b.co", organization_id: "evil" });
    db.update("contacts", { organization_id: "evil", company: "x" });
    db.delete("contacts");
    expect(calls).toEqual([
      `select contacts:eq:organization_id=${ORG}`,
      `insert contacts:org=${ORG}`,
      "update contacts:hasOrg=false",
      `update contacts:eq:organization_id=${ORG}`,
      `delete contacts:eq:organization_id=${ORG}`,
    ]);
  });
});
