import { MAX_DELIVERY_STATUS_BYTES } from "@/lib/sync/types";

// Minimal RFC 5322 / MIME reader for inbound mail: headers, address, subject, best text body. Pure.
export type Headers = Map<string, string>;
export type ParsedMessage = { headers: Headers; text: string | null; html: string | null; deliveryStatus?: string };

export function decodeWords(value: string): string {
  return value
    .replace(/(=\?[^?]+\?[bBqQ]\?[^?]*\?=)\s+(?==\?)/g, "$1")
    .replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_m, cs: string, enc: string, data: string) => {
      const bytes = enc.toLowerCase() === "b" ? Buffer.from(data, "base64") : decodeQuotedPrintable(data.replace(/_/g, " "), true);
      return decodeCharset(bytes, cs);
    });
}

export function decodeCharset(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset.trim().toLowerCase() || "utf-8").decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

export function decodeQuotedPrintable(input: string, header = false): Buffer {
  const s = header ? input : input.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const hex = s.slice(i + 1, i + 3);
    if (s[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else out.push(s.charCodeAt(i) & 0xff);
  }
  return Buffer.from(out);
}

function splitHead(raw: Buffer): { head: string; body: Buffer } {
  const crlf = raw.indexOf("\r\n\r\n");
  const lf = raw.indexOf("\n\n");
  const useLf = lf >= 0 && (crlf < 0 || lf < crlf);
  const at = useLf ? lf : crlf;
  if (at < 0) return { head: raw.toString("latin1"), body: Buffer.alloc(0) };
  return { head: raw.subarray(0, at).toString("latin1"), body: raw.subarray(at + (useLf ? 2 : 4)) };
}

export function parseHeaders(head: string): Headers {
  const out: Headers = new Map();
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    if (!out.has(name)) out.set(name, line.slice(i + 1).trim());
    else if (name === "x-failed-recipients") out.set(name, "");
  }
  return out;
}

function param(value: string, name: string): string | null {
  const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i").exec(value);
  return m ? (m[1] ?? m[2]) : null;
}

function decodeBody(body: Buffer, encoding: string | undefined, charset: string): string {
  const e = (encoding ?? "7bit").toLowerCase();
  const bytes = e === "base64" ? Buffer.from(body.toString("latin1").replace(/\s+/g, ""), "base64") : e === "quoted-printable" ? decodeQuotedPrintable(body.toString("latin1")) : body;
  return decodeCharset(bytes, charset);
}

// Walks the MIME tree (depth and part count bounded) and keeps the first text/plain and text/html it meets.
export function parseMessage(raw: Buffer): ParsedMessage {
  const { head, body } = splitHead(raw);
  const headers = parseHeaders(head);
  const found: { text: string | null; html: string | null } = { text: null, html: null };
  const reports: string[] = [];
  const reportRoot = /^multipart\/report(?:[ \t]*;|$)/i.test(headers.get("content-type") ?? "");
  let parts = 0;
  function walk(h: Headers, b: Buffer, depth: number) {
    if (depth > 6 || ++parts > 50) return;
    const type = (h.get("content-type") ?? "text/plain").toLowerCase();
    const mime = type.split(";")[0].trim();
    if (mime.startsWith("multipart/")) {
      const boundary = param(h.get("content-type") ?? "", "boundary");
      if (!boundary) return;
      const text = b.toString("latin1");
      const escaped = boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const delimiter = new RegExp(`^--${escaped}(--)?[ \\t]*(?:\\r?\\n|$)`, "gm");
      let previous: number | undefined;
      let closed = false;
      for (const match of text.matchAll(delimiter)) {
        if (previous !== undefined) walk2(Buffer.from(text.slice(previous, match.index), "latin1"), depth + 1);
        closed = !!match[1];
        if (match[1] || parts >= 50) break;
        previous = match.index + match[0].length;
      }
      if (!closed && previous !== undefined && parts < 50) walk2(Buffer.from(text.slice(previous), "latin1"), depth + 1);
      if (!closed && depth === 0) reports.length = 0;
      return;
    }
    if (mime === "message/delivery-status" && (depth === 0 || (depth === 1 && reportRoot))) {
      reports.push(b.length <= MAX_DELIVERY_STATUS_BYTES ? decodeBody(b, h.get("content-transfer-encoding"), "utf-8") : "");
      return;
    }
    if ((h.get("content-disposition") ?? "").toLowerCase().startsWith("attachment")) return;
    const charset = param(h.get("content-type") ?? "", "charset") ?? "utf-8";
    if (mime === "text/plain" && found.text === null) found.text = decodeBody(b, h.get("content-transfer-encoding"), charset);
    else if (mime === "text/html" && found.html === null) found.html = decodeBody(b, h.get("content-transfer-encoding"), charset);
  }
  function walk2(part: Buffer, depth: number) {
    const s = splitHead(part);
    walk(parseHeaders(s.head), s.body, depth);
  }
  walk(headers, body, 0);
  return { headers, text: found.text, html: found.html, deliveryStatus: reports.length === 1 ? reports[0] || undefined : undefined };
}
