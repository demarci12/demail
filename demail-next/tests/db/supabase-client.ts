// The part of supabase-js the workspace export and import use, answered by the test database with PostgREST's rules: JSON rows, error codes, one statement per request.
import type { SupabaseClient } from "@supabase/supabase-js";
import { asRole, type Db, type Role } from "./harness";

const ident = (name: string) => `"${name.trim().replaceAll('"', "")}"`;
type Hook = (verb: string, table: string) => void;

class Query implements PromiseLike<{ data: unknown; error: { code: string; message: string } | null }> {
  private verb = "select";
  private columns = "*";
  private body: Record<string, unknown>[] = [];
  private conflict = "";
  private where: string[] = [];
  private args: unknown[] = [];
  private tail = "";
  private sort: string[] = [];
  private one = false;
  constructor(private db: Db, private role: Role, private user: string | null, private table: string, private hook?: Hook) {}
  private arg(value: unknown) {
    this.args.push(value);
    return `$${this.args.length}`;
  }
  private filter(sql: string) {
    this.where.push(sql);
    return this;
  }
  select(columns: string) { this.columns = columns.split(",").map(ident).join(", "); return this; }
  insert(rows: object | object[]) { this.verb = "insert"; this.body = [rows].flat() as Record<string, unknown>[]; return this; }
  upsert(rows: object[], o: { onConflict: string }) { this.insert(rows); this.conflict = ` on conflict (${o.onConflict}) do nothing`; return this; }
  update(values: object) { this.verb = "update"; this.body = [values as Record<string, unknown>]; return this; }
  delete() { this.verb = "delete"; return this; }
  eq(c: string, v: unknown) { return this.filter(`${ident(c)} = ${this.arg(v)}`); }
  lt(c: string, v: unknown) { return this.filter(`${ident(c)} < ${this.arg(v)}`); }
  in(c: string, v: unknown[]) { return this.filter(v.length ? `${ident(c)} in (${v.map((x) => this.arg(x)).join(", ")})` : "false"); }
  ilike(c: string, v: string) { return this.filter(`${ident(c)} ilike ${this.arg(v.replaceAll("*", "%"))}`); }
  not(c: string, op: "is", v: null) { return this.filter(`${ident(c)} ${op} not ${v}`); }
  order(c: string, o?: { ascending?: boolean }) { this.sort.push(`${ident(c)}${o?.ascending === false ? " desc" : ""}`); return this; }
  range(from: number, to: number) { this.tail = ` limit ${to - from + 1} offset ${from}`; return this; }
  maybeSingle() { this.one = true; return this; }
  single() { return this.maybeSingle(); }
  limit(n: number) { this.tail = ` limit ${n}`; return this; }

  private async run() {
    this.hook?.(this.verb, this.table);
    const table = `public.${ident(this.table)}`;
    if (this.verb === "insert") {
      let inserted: unknown[] | null = null;
      const columns = [...new Set(this.body.flatMap((r) => Object.keys(r)))].map(ident).join(", ");
      await this.db.query(`insert into ${table} (${columns}) select ${columns} from json_populate_recordset(null::${table}, $1::json)${this.conflict}${this.columns === "*" ? "" : ` returning ${this.columns}`}`, [JSON.stringify(this.body)]).then((r) => (inserted = r.rows));
      return inserted;
    }
    const set = this.verb === "update" ? Object.entries(this.body[0]).map(([c, v]) => `${ident(c)} = ${this.arg(v)}`).join(", ") : "";
    const where = this.where.length ? ` where ${this.where.join(" and ")}` : "";
    if (this.verb === "select") {
      const sort = this.sort.length ? ` order by ${this.sort.join(", ")}` : "";
      const { rows } = await this.db.query<{ data: unknown }>(`select coalesce(json_agg(q), '[]'::json) as data from (select ${this.columns} from ${table}${where}${sort}${this.tail}) q`, this.args);
      return rows[0].data;
    }
    await this.db.query(this.verb === "update" ? `update ${table} set ${set}${where}` : `delete from ${table}${where}`, this.args);
    return null;
  }
  then<A, B>(done?: ((v: { data: unknown; error: { code: string; message: string } | null }) => A | PromiseLike<A>) | null, failed?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return asRole(this.db, this.role, this.user, () => this.run())
      .then((data) => ({ data: this.one ? ((data as unknown[] | null)?.[0] ?? null) : data, error: null }), (e: { code?: string; message: string }) => ({ data: null, error: { code: e.code ?? "", message: e.message } }))
      .then(done, failed);
  }
}

export function testClient(db: Db, role: Role, user: string | null, hook?: Hook): SupabaseClient {
  return {
    from: (table: string) => new Query(db, role, user, table, hook),
    rpc: async (name: string, args: Record<string, unknown>) => {
      const list = Object.keys(args).map((k, i) => `${ident(k)} => $${i + 1}`).join(", ");
      const data = await asRole(db, role, user, async () => (await db.query<{ v: unknown }>(`select public.${ident(name)}(${list}) as v`, Object.values(args))).rows[0].v);
      return { data, error: null };
    },
  } as unknown as SupabaseClient;
}
