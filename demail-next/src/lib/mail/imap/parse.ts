// Pure IMAP response parsing (RFC 9051 / 3501 subset). No I/O, no imports, so the poller can reuse it.
export type Token =
  | { t: "atom"; v: string }
  | { t: "str"; v: string }
  | { t: "lit"; v: Buffer }
  | { t: "list"; v: Token[] };

export type Response = { kind: "untagged" | "tagged" | "continuation"; tag: string; tokens: Token[]; status?: string; code?: string; text: string };

// Splits a byte stream into complete responses (a line plus any literals it announces). `rest` is the unfinished tail.
export function splitResponses(buf: Buffer): { responses: Buffer[]; rest: Buffer } {
  const responses: Buffer[] = [];
  let start = 0;
  let pos = 0;
  while (pos < buf.length) {
    const eol = buf.indexOf("\r\n", pos);
    if (eol < 0) break;
    const m = /\{(\d+)\+?\}$/.exec(buf.subarray(pos, eol).toString("latin1"));
    if (m) {
      const end = eol + 2 + Number(m[1]);
      if (end > buf.length) break;
      pos = end;
      continue;
    }
    responses.push(buf.subarray(start, eol));
    pos = start = eol + 2;
  }
  return { responses, rest: buf.subarray(start) };
}

class Reader {
  i = 0;
  constructor(readonly b: Buffer) {}
  peek() {
    return this.b[this.i];
  }
  skipSpace() {
    while (this.b[this.i] === 0x20) this.i++;
  }
  done() {
    return this.i >= this.b.length;
  }
}

const SPECIAL = new Set([0x20, 0x28, 0x29]);

function readToken(r: Reader): Token | null {
  r.skipSpace();
  if (r.done()) return null;
  const c = r.peek();
  if (c === 0x28) {
    r.i++;
    const items: Token[] = [];
    for (;;) {
      r.skipSpace();
      if (r.done()) return { t: "list", v: items };
      if (r.peek() === 0x29) {
        r.i++;
        return { t: "list", v: items };
      }
      const next = readToken(r);
      if (!next) return { t: "list", v: items };
      items.push(next);
    }
  }
  if (c === 0x22) {
    r.i++;
    let out = "";
    while (!r.done() && r.peek() !== 0x22) {
      if (r.peek() === 0x5c) r.i++;
      out += String.fromCharCode(r.b[r.i] ?? 0);
      r.i++;
    }
    r.i++;
    return { t: "str", v: Buffer.from(out, "latin1").toString("utf8") };
  }
  if (c === 0x7b) {
    const close = r.b.indexOf(0x7d, r.i);
    const n = Number(r.b.subarray(r.i + 1, close).toString("latin1").replace("+", ""));
    const from = close + 3;
    r.i = from + n;
    return { t: "lit", v: r.b.subarray(from, from + n) };
  }
  // Atom: runs to a space or parenthesis, except inside [..] where spaces and parentheses belong to it.
  const from = r.i;
  let depth = 0;
  while (!r.done()) {
    const ch = r.peek();
    if (ch === 0x5b) depth++;
    else if (ch === 0x5d && depth > 0) depth--;
    else if (depth === 0 && SPECIAL.has(ch)) break;
    r.i++;
  }
  return { t: "atom", v: r.b.subarray(from, r.i).toString("latin1") };
}

export function parseResponse(raw: Buffer): Response {
  const r = new Reader(raw);
  const first = readToken(r);
  const tag = first && first.t === "atom" ? first.v : "";
  if (tag === "+") return { kind: "continuation", tag, tokens: [], text: raw.subarray(2).toString("latin1") };
  const tokens: Token[] = [];
  let status: string | undefined;
  let code: string | undefined;
  let text = "";
  const status2 = new Set(["OK", "NO", "BAD", "BYE", "PREAUTH"]);
  const save = r.i;
  const second = readToken(r);
  if (second && second.t === "atom" && status2.has(second.v.toUpperCase())) {
    status = second.v.toUpperCase();
    r.skipSpace();
    const rest = raw.subarray(r.i).toString("latin1");
    const m = /^\[([^\]]*)\]\s*(.*)$/s.exec(rest);
    code = m ? m[1] : undefined;
    text = m ? m[2] : rest;
    return { kind: tag === "*" ? "untagged" : "tagged", tag, tokens: [], status, code, text };
  }
  r.i = save;
  for (let t = readToken(r); t; t = readToken(r)) tokens.push(t);
  return { kind: tag === "*" ? "untagged" : "tagged", tag, tokens, text };
}

const atom = (t: Token | undefined) => (t && (t.t === "atom" || t.t === "str") ? t.v : null);

export type Fetched = { seq: number; uid: number | null; flags: string[]; internalDate: string | null; body: Buffer | null };

// `* 5 FETCH (UID 7 FLAGS (\Seen) INTERNALDATE "..." BODY[] {n}...)`
export function parseFetch(res: Response): Fetched | null {
  const [seq, kind, data] = res.tokens;
  if (res.kind !== "untagged" || atom(kind)?.toUpperCase() !== "FETCH" || data?.t !== "list") return null;
  const out: Fetched = { seq: Number(atom(seq)), uid: null, flags: [], internalDate: null, body: null };
  const items = data.v;
  for (let i = 0; i + 1 < items.length; i += 2) {
    const name = atom(items[i])?.toUpperCase() ?? "";
    const value = items[i + 1];
    if (name === "UID") out.uid = Number(atom(value));
    else if (name === "FLAGS" && value.t === "list") out.flags = value.v.map((f) => atom(f) ?? "");
    else if (name === "INTERNALDATE") out.internalDate = atom(value);
    else if (name.startsWith("BODY[") || name.startsWith("RFC822")) out.body = value.t === "lit" ? value.v : value.t === "str" ? Buffer.from(value.v, "latin1") : null;
  }
  return out;
}

// `* SEARCH 4 9 12` and the ESEARCH form `* ESEARCH (TAG "a") UID ALL 4,9:12`.
export function parseSearch(responses: Response[]): number[] {
  const out: number[] = [];
  for (const res of responses) {
    const [name, ...rest] = res.tokens;
    const n = atom(name)?.toUpperCase();
    if (n === "SEARCH") for (const t of rest) if (t.t === "atom" && /^\d+$/.test(t.v)) out.push(Number(t.v));
    if (n === "ESEARCH") {
      const all = rest.findIndex((t) => t.t === "atom" && t.v.toUpperCase() === "ALL");
      const set = all >= 0 ? atom(rest[all + 1]) : null;
      for (const part of (set ?? "").split(",")) {
        const [a, b] = part.split(":").map(Number);
        if (Number.isFinite(a)) for (let x = a; x <= (Number.isFinite(b) ? b : a) && out.length < 100_000; x++) out.push(x);
      }
    }
  }
  return out;
}

export type Selected = { exists: number; uidValidity: number; uidNext: number };

export function parseSelect(responses: Response[]): Selected {
  const s: Selected = { exists: 0, uidValidity: 0, uidNext: 1 };
  for (const res of responses) {
    const m = /^(UIDVALIDITY|UIDNEXT)\s+(\d+)/i.exec(res.code ?? "");
    if (m && m[1].toUpperCase() === "UIDVALIDITY") s.uidValidity = Number(m[2]);
    else if (m) s.uidNext = Number(m[2]);
    if (res.kind === "untagged" && res.tokens.length >= 2 && atom(res.tokens[1])?.toUpperCase() === "EXISTS") s.exists = Number(atom(res.tokens[0]));
  }
  return s;
}

export type Folder = { name: string; attrs: string[] };

// `* LIST (\HasNoChildren \Junk) "/" "Spam"`
export function parseList(responses: Response[]): Folder[] {
  const out: Folder[] = [];
  for (const res of responses) {
    const [kind, attrs, , name] = res.tokens;
    if (atom(kind)?.toUpperCase() !== "LIST" || attrs?.t !== "list") continue;
    const n = atom(name) ?? (name?.t === "lit" ? name.v.toString("utf8") : null);
    if (n) out.push({ name: n, attrs: attrs.v.map((a) => (atom(a) ?? "").toLowerCase()) });
  }
  return out;
}

const SPAM_NAMES = ["spam", "junk", "junk email", "junk e-mail", "junk mail", "bulk", "bulk mail", "[gmail]/spam", "inbox.spam", "inbox.junk"];

// The configured folder when it exists, else the \Junk special-use folder, else a common name.
export function pickSpamFolder(folders: Folder[], configured: string | null): string | null {
  const byName = (n: string) => folders.find((f) => f.name.toLowerCase() === n.toLowerCase())?.name;
  if (configured && byName(configured)) return byName(configured) ?? null;
  const junk = folders.find((f) => f.attrs.includes("\\junk"));
  if (junk) return junk.name;
  for (const n of SPAM_NAMES) if (byName(n)) return byName(n) ?? null;
  return null;
}

export function capabilities(responses: Response[]): string[] {
  const caps: string[] = [];
  for (const res of responses) {
    const src = res.code?.toUpperCase().startsWith("CAPABILITY") ? res.code.split(/\s+/).slice(1) : atom(res.tokens[0])?.toUpperCase() === "CAPABILITY" ? res.tokens.slice(1).map((t) => atom(t) ?? "") : [];
    caps.push(...src.map((c) => c.toUpperCase()));
  }
  return caps;
}

// `[COPYUID 38505 304 3956]`, on the tagged answer or on an untagged OK.
export function parseCopyUid(responses: Response[]): { uidValidity: number; uid: number } | null {
  for (const res of responses) {
    const m = /^COPYUID\s+(\d+)\s+\d+\s+(\d+)$/i.exec((res.code ?? "").trim());
    if (m) return { uidValidity: Number(m[1]), uid: Number(m[2]) };
  }
  return null;
}

export function parseFetchedHeaders(raw: Buffer): { messageId: string | null; ref: string | null; references: string | null } {
  const text = raw.toString("utf8").replace(/\r?\n[ \t]+/g, " ");
  const value = (name: string) => new RegExp(`^${name}:[ \\t]*(.*)$`, "im").exec(text)?.[1].trim() || null;
  return { messageId: value("message-id"), ref: value("x-demail-ref"), references: value("references") };
}
