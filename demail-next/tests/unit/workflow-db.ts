import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export const id = "11111111-1111-4111-8111-111111111111";
export const other = "22222222-2222-4222-8222-222222222222";
export function form(values: Record<string, string | undefined> = {}) {
  const f = new FormData();
  for (const [k,v] of Object.entries(values)) if (v !== undefined) f.append(k,v);
  return f;
}

// Exercise the Supabase query builder, replacing only its HTTP transport.
export function workflowDb() {
  const calls: { key: string; query: URLSearchParams; body: Record<string, unknown> }[] = [];
  const rows: Record<string, unknown> = {};
  const failures = new Set<string>();
  const errorMessages = new Map<string,string>();
  const errorCodes = new Map<string,string>();
  const client = createClient<Database>("https://db.example.org", "test", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const key = init?.method + ":" + url.pathname.split("/").pop();
      calls.push({ key, query: url.searchParams, body: JSON.parse(String(init?.body ?? "{}")) });
      if (failures.has(key) || errorCodes.has(key)) return Response.json({ code: errorCodes.get(key) ?? "23503", message: errorMessages.get(key) ?? "failed" }, { status: 400 });
      const status = url.searchParams.get("site_status");
      const result = rows[key + ":" + status] ?? (Object.hasOwn(rows, key) ? rows[key] : []);
      const filter = url.searchParams.get("id");
      const value = init?.method === "GET" && filter?.startsWith("eq.") && Array.isArray(result)
        ? result.filter(row => !row.id || row.id === filter.slice(3)) : result;
      const count = Array.isArray(value) ? value.length : 1;
      const headers = { "content-range": "0-0/" + count };
      if (init?.method === "HEAD") return new Response(null, { headers });
      const single = new Headers(init?.headers).get("accept")?.includes("object");
      return Response.json(single && Array.isArray(value) ? value[0] ?? null : value, { headers });
    } },
  });
  const ctx = { supabase: client, org: { id: "org" }, user: { id: "actor" }, canWrite: true, canManage: true };
  return { client, calls, rows, failures, errorCodes, errorMessages, ctx, all: (key: string) => calls.filter(c => c.key === key) };
}
