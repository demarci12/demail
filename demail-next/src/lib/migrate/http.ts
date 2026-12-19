import "server-only";

export type ProviderErrorKind = "key" | "forbidden" | "not_found" | "rate" | "unavailable" | "bad" | "deadline";
// Carries a kind only: a message or URL from the other side could hold the API key.
export class ProviderError extends Error {
  constructor(readonly kind: ProviderErrorKind, readonly retryAfterMs = 0) {
    super(`provider ${kind}`);
    this.name = "ProviderError";
  }
}
export const isTransient = (e: ProviderError) => e.kind === "rate" || e.kind === "unavailable" || e.kind === "deadline";

const MAX_BODY = 16 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_INLINE_WAIT_MS = 5_000;

export type ClientOptions = { deadline?: number; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> };
type Auth = { headers?: Record<string, string>; query?: Record<string, string> };

// base is always one of the two connectors' constants; only the path and query vary, and a redirect is refused so the key never leaves that host.
export function providerClient(base: string, auth: Auth, opts: ClientOptions = {}) {
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const left = () => (opts.deadline ? opts.deadline - Date.now() : Number.POSITIVE_INFINITY);

  async function once(url: URL, body: unknown): Promise<unknown> {
    let res: Response;
    let text: string;
    try {
      res = await doFetch(url, {
        method: body === undefined ? "GET" : "POST",
        headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }), ...auth.headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (Number(res.headers.get("content-length") ?? 0) > MAX_BODY) throw new ProviderError("bad");
      text = await readCapped(res);
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError("unavailable");
    }
    if (res.status === 401) throw new ProviderError("key");
    if (res.status === 403) throw new ProviderError("forbidden");
    if (res.status === 404) throw new ProviderError("not_found");
    if (res.status === 429) throw new ProviderError("rate", retryAfter(res.headers.get("retry-after")));
    if (res.status >= 500) throw new ProviderError("unavailable", retryAfter(res.headers.get("retry-after")));
    if (!res.ok) throw new ProviderError("bad");
    try {
      return JSON.parse(text);
    } catch {
      throw new ProviderError("bad");
    }
  }

  async function request(path: string, query: Record<string, string>, body?: unknown): Promise<unknown> {
    const url = new URL(base + path);
    for (const [k, v] of Object.entries({ ...query, ...auth.query })) url.searchParams.set(k, v);
    for (let attempt = 1; ; attempt++) {
      if (left() <= 0) throw new ProviderError("deadline");
      try {
        return await once(url, body);
      } catch (e) {
        if (!(e instanceof ProviderError) || !isTransient(e)) throw e;
        const wait = Math.max(e.retryAfterMs, 1000 * 2 ** (attempt - 1));
        // A longer wait goes back to the job, which comes back on a later minute.
        if (attempt >= 3 || wait > MAX_INLINE_WAIT_MS || wait >= left()) throw e;
        await sleep(wait);
      }
    }
  }
  return {
    get: (path: string, query: Record<string, string> = {}) => request(path, query),
    // For listings the provider serves over POST; nothing here may change anything on the other side.
    readByPost: (path: string, body: Record<string, unknown>) => request(path, {}, body),
  };
}
export type ProviderClient = ReturnType<typeof providerClient>;

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      throw new ProviderError("bad");
    }
    out += decoder.decode(value, { stream: true });
  }
}

function retryAfter(value: string | null): number {
  if (!value) return 0;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 15 * 60_000) : 0;
}

// Tolerant readers for replies that mix numbers, strings and nulls.
export type Rec = Record<string, unknown>;
export const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
export const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : []);
export const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
export const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : 0;
  return Number.isFinite(n) ? n : 0;
};
export const scalar = (v: unknown): string => (typeof v === "boolean" ? String(v) : str(v));
// A bare array, or one wrapped under data or a named key; anything else is an unreadable reply rather than an empty list.
export function unwrap(v: unknown, ...keys: string[]): Rec[] {
  if (Array.isArray(v)) return list(v);
  for (const k of ["data", ...keys]) if (Array.isArray(rec(v)[k])) return list(rec(v)[k]);
  throw new ProviderError("bad");
}
