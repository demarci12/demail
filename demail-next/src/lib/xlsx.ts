// Reads the first visible sheet of an Excel workbook (.xlsx) as text cells. Only what a contact list needs: no formulas, charts or formatting.
import { unzipSync } from "fflate";

export type SheetError = "old_excel" | "locked" | "damaged" | "too_large";
export class SheetFailure extends Error {
  constructor(readonly code: SheetError) {
    super(code);
  }
}

const MAX_PART = 100 * 1024 * 1024;
export const MAX_SHEET_ROWS = 200_000;
const MAX_COLUMNS = 200;

export const looksZipped = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
// The container of old .xls files, which Excel also uses around a workbook that has a password.
export const looksOldOffice = (bytes: Uint8Array) => bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const char = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "");
const unescapeXml = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) =>
    e[0] !== "#" ? (ENTITIES[e] ?? all) : char(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const attribute = (attributes: string, name: string) => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return found ? unescapeXml(found[1] ?? found[2]) : undefined;
};
// Every <tag>, with or without a namespace prefix, as its attributes and inner text.
function* elements(xml: string, tag: string): Generator<{ attributes: string; inner: string }> {
  const pattern = new RegExp(`<(?:\\w+:)?${tag}(\\s(?:[^>"']|"[^"]*"|'[^']*')*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${tag}\\s*>)`, "g");
  for (let m = pattern.exec(xml); m; m = pattern.exec(xml)) yield { attributes: m[1] ?? "", inner: m[2] ?? "" };
}
const textOf = (xml: string) => {
  let out = "";
  for (const t of elements(xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, ""), "t")) out += unescapeXml(t.inner);
  return out.replace(/_x([\dA-F]{4})_/g, (_, hex: string) => char(parseInt(hex, 16)));
};

// Which cell styles show a number as a date.
function dateStyles(xml: string): boolean[] {
  const custom = new Set<string>();
  for (const f of elements(xml, "numFmt")) {
    const code = (attribute(f.attributes, "formatCode") ?? "").replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "");
    if (/[yd]/i.test(code)) custom.add(attribute(f.attributes, "numFmtId") ?? "");
  }
  const [cells] = elements(xml, "cellXfs");
  return [...elements(cells?.inner ?? "", "xf")].map(({ attributes }) => {
    const id = attribute(attributes, "numFmtId") ?? "0";
    return (Number(id) >= 14 && Number(id) <= 17) || id === "22" || custom.has(id);
  });
}

const columnIndex = (ref: string) => {
  let n = 0;
  for (const c of ref) {
    const code = c.charCodeAt(0) - 64;
    if (code < 1 || code > 26) break;
    n = n * 26 + code;
  }
  return n - 1;
};

export function readSheet(bytes: Uint8Array): string[][] {
  if (looksOldOffice(bytes)) {
    // UTF-16 names inside the container tell a password-protected workbook from an old .xls file.
    const names = new TextDecoder("utf-16le").decode(bytes.subarray(0, bytes.length & ~1));
    throw new SheetFailure(names.includes("EncryptedPackage") ? "locked" : "old_excel");
  }
  let tooLarge = false;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (!/^xl\/(workbook|sharedStrings|styles|worksheets\/[^/]+|_rels\/workbook)\.xml(\.rels)?$/i.test(file.name)) return false;
        if (file.originalSize > MAX_PART) tooLarge = true;
        return !tooLarge;
      },
    });
  } catch {
    throw new SheetFailure("damaged");
  }
  if (tooLarge) throw new SheetFailure("too_large");
  const part = (path: string) => {
    const name = Object.keys(files).find((f) => f.toLowerCase() === path.toLowerCase());
    return name ? new TextDecoder().decode(files[name]) : "";
  };

  const workbook = part("xl/workbook.xml");
  const sheets = [...elements(workbook, "sheet")].map((s) => s.attributes);
  const sheet = sheets.find((s) => !/hidden/i.test(attribute(s, "state") ?? "")) ?? sheets[0];
  const relation = sheet && attribute(sheet, "\\w+:id");
  const target = [...elements(part("xl/_rels/workbook.xml.rels"), "Relationship")].find((r) => attribute(r.attributes, "Id") === relation);
  const path = (target && attribute(target.attributes, "Target")) ?? "worksheets/sheet1.xml";
  const xml = part(path.startsWith("/") ? path.slice(1) : `xl/${path}`);
  if (!workbook || !xml) throw new SheetFailure("damaged");

  const shared = [...elements(part("xl/sharedStrings.xml"), "si")].map((s) => textOf(s.inner));
  const dates = dateStyles(part("xl/styles.xml"));
  const [properties] = elements(workbook, "workbookPr");
  const from1904 = /^(1|true)$/.test(attribute(properties?.attributes ?? "", "date1904") ?? "");

  const rows: string[][] = [];
  for (const row of elements(xml, "row")) {
    if (rows.length >= MAX_SHEET_ROWS) throw new SheetFailure("too_large");
    const cells: string[] = [];
    const seen = new Set<number>();
    for (const { attributes, inner } of elements(row.inner, "c")) {
      const ref = attribute(attributes, "r");
      const at = ref ? columnIndex(ref) : cells.length;
      if (at < 0 || seen.has(at)) throw new SheetFailure("damaged");
      seen.add(at);
      const type = attribute(attributes, "t") ?? "n";
      const [v] = elements(inner, "v");
      const raw = unescapeXml(v?.inner ?? "");
      let value = raw;
      if (type === "s") value = shared[Number(raw)] ?? "";
      else if (type === "inlineStr") value = textOf(inner);
      else if (type === "b") value = raw === "1" ? "true" : "false";
      else if (type === "e") value = "";
      else if (type === "n" && raw.trim()) {
        const n = Number(raw);
        if (!Number.isFinite(n)) value = raw;
        else if (dates[Number(attribute(attributes, "s") ?? 0)] && n >= 1 && n < 2_958_466) {
          value = new Date(Math.floor(n + (from1904 ? 1462 : 0) - 25_569) * 86_400_000).toISOString().slice(0, 10);
          // A long number such as a phone number is stored as 3.612345678E10; 15 digits is all Excel keeps.
        } else value = String(Number(n.toPrecision(15)));
      }
      if (at >= MAX_COLUMNS) {
        if (value.trim()) throw new SheetFailure("too_large");
        continue;
      }
      while (cells.length < at) cells.push("");
      cells[at] = value;
    }
    rows.push(cells);
  }
  return rows;
}

// The first row with anything in it names the columns, like a CSV; empty rows and columns without any content are left out.
export function sheetToTable(cells: string[][]): { headers: string[]; rows: Record<string, string>[] } {
  const filled = cells.filter((row) => row.some((cell) => cell.trim()));
  const [first = [], ...body] = filled;
  const width = body.reduce((most, row) => Math.max(most, row.length), first.length);
  const seen = new Set<string>();
  const columns: { header: string; at: number }[] = [];
  for (let at = 0; at < width; at++) {
    const name = (first[at] ?? "").trim();
    if (!name && !body.some((row) => row[at]?.trim())) continue;
    let header = name || `Column ${at + 1}`;
    for (let n = 1; seen.has(header); n++) header = `${name || `Column ${at + 1}`}_${n}`;
    seen.add(header);
    columns.push({ header, at });
  }
  return { headers: columns.map((c) => c.header), rows: body.map((row) => Object.fromEntries(columns.map((c) => [c.header, row[c.at] ?? ""]))) };
}

// Renaming duplicate flags (e.g. "Opt out_1") could hide an unsubscribe.
export function contactSheet(cells: string[][]) {
  const headers = cells.find(row => row.some(cell => cell.trim()))?.map(cell => cell.trim()).filter(Boolean) ?? [];
  if (new Set(headers).size !== headers.length) return null;
  return sheetToTable(cells);
}
