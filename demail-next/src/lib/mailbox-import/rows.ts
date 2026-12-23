import { importEmail, parseCsvText, rowsToCsv } from "@/lib/csv";
import { sheetToTable } from "@/lib/xlsx";
import { hasSafeNameContent, nameFromEmail } from "@/lib/input";
import { presetById, securityForPort, type Security, type ServerSide } from "@/lib/mail/smtp/presets";
import { hostFromServer, type MailHost } from "./providers";

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
// Rows tested at the same time; one server action call carries one batch.
export const IMPORT_BATCH = 4;

export const MAILBOX_FIELDS = [
  "email", "name", "first_name", "last_name", "password", "app_password", "smtp_password", "imap_password",
  "username", "smtp_username", "imap_username", "smtp_host", "smtp_port", "smtp_security", "imap_host", "imap_port", "imap_security",
] as const;
export type MailboxField = (typeof MAILBOX_FIELDS)[number];
export type MailboxTarget = MailboxField | "ignore";
export type MailboxMapping = Record<string, MailboxTarget>;

const ALIASES: Record<MailboxField, string> = {
  email: "email emailaddress address mailbox fromemail emailaccount senderemail inbox account mailboxemail emailid mail emailcím postafiók fiók",
  name: "name displayname fromname sendername sendersname fullname smtpfromname név feladóneve feladó teljesnév megjelenítettnév",
  first_name: "firstname first givenname keresztnév",
  last_name: "lastname last surname familyname vezetéknév",
  password: "password pass pwd accountpassword mailboxpassword emailpassword jelszó",
  app_password: "apppassword applicationpassword appspecificpassword googleapppassword alkalmazásjelszó",
  smtp_password: "smtppassword smtppass",
  imap_password: "imappassword imappass",
  username: "username user login loginemail felhasználónév",
  smtp_username: "smtpusername smtpuser smtplogin smtpemail",
  imap_username: "imapusername imapuser imaplogin imapemail",
  smtp_host: "smtphost smtpserver outgoingserver smtpszerver smtpkiszolgáló kimenőszerver",
  smtp_port: "smtpport outgoingport kimenőport",
  smtp_security: "smtpsecurity smtpencryption smtpssl smtpporttype smtptls",
  imap_host: "imaphost imapserver incomingserver imapszerver imapkiszolgáló bejövőszerver",
  imap_port: "imapport incomingport bejövőport",
  imap_security: "imapsecurity imapencryption imapssl imapporttype imaptls",
};
// Accents are dropped on both sides, so "Jelszo" and "Jelszó" are the same column.
const normalizeHeader = (header: string) => header.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const FIELD_BY_ALIAS = new Map(MAILBOX_FIELDS.flatMap((field) => ALIASES[field].split(" ").map((alias) => [normalizeHeader(alias), field] as const)));

// Each field is taken by the first column that names it; a second one stays ignored until the user decides.
export function guessMapping(headers: string[]): MailboxMapping {
  const taken = new Set<MailboxField>();
  return Object.fromEntries(
    headers.map((header) => {
      const field = FIELD_BY_ALIAS.get(normalizeHeader(header));
      if (!field || taken.has(field)) return [header, "ignore"];
      taken.add(field);
      return [header, field];
    }),
  );
}

// Columns of a list without a header line are recognised by what they hold.
function guessFromValues(headers: string[], rows: Record<string, string>[]): MailboxMapping {
  const mapping: MailboxMapping = Object.fromEntries(headers.map((header) => [header, "ignore"]));
  const every = (header: string, test: (value: string) => boolean) => {
    const values = rows.map((row) => (row[header] ?? "").trim()).filter(Boolean);
    return values.length > 0 && values.every(test);
  };
  const place = (field: MailboxField, test: (value: string) => boolean) => {
    const header = headers.find((h) => mapping[h] === "ignore" && every(h, test));
    if (header !== undefined) mapping[header] = field;
    return header;
  };
  const email = place("email", (v) => importEmail(v) !== "") ?? headers.find((h) => rows.some((row) => importEmail(row[h]) !== ""));
  if (email !== undefined) mapping[email] = "email";
  place("smtp_host", (v) => /^smtp[\w-]*\.[\w.-]+$/i.test(v));
  place("imap_host", (v) => /^imap[\w-]*\.[\w.-]+$/i.test(v));
  place("smtp_port", (v) => ["25", "465", "587", "2525"].includes(v));
  place("imap_port", (v) => ["143", "993"].includes(v));
  const next = email === undefined ? undefined : headers[headers.indexOf(email) + 1];
  if (next !== undefined && mapping[next] === "ignore") mapping[next] = "password";
  return mapping;
}

const ADDRESS = /[^\s@"',;:|]+@[^\s@"',;:|]+/;
export type ImportTable = { headers: string[]; rows: Record<string, string>[]; mapping: MailboxMapping };

// Reads a CSV with or without a header line, or a pasted "address:password" list.
export function readMailboxTable(raw: string): ImportTable {
  const text = raw.replace(/^\uFEFF/, "").trim();
  const first = text.split(/\r?\n|\r/, 1)[0];
  const address = ADDRESS.exec(first);
  if (!address) {
    const { headers, rows } = parseCsvText(text);
    return { headers, rows, mapping: guessMapping(headers) };
  }
  const separator = first.slice(address.index + address[0].length).replace(/^"/, "").charAt(0);
  if (address.index === 0 && (separator === ":" || separator === " ")) {
    const rows = text.split(/\r\n|\n|\r/).filter((line) => line.trim()).map((line) => {
      const match = /^\s*([^\s:]+)(?:\s*:|\s+)(.*)$/.exec(line);
      return { email: match ? match[1] : line.trim(), password: match ? match[2].trim() : "" };
    });
    return { headers: ["email", "password"], rows, mapping: { email: "email", password: "password" } };
  }
  const delimiter = separator || first.slice(0, address.index).replace(/"$/, "").trim().slice(-1) || ",";
  const width = Math.max(parseCsvText(text).headers.length, 1);
  const names = Array.from({ length: width }, (_, index) => String(index + 1));
  const { headers, rows } = parseCsvText(`${names.join(delimiter)}\n${text}`);
  return { headers, rows, mapping: guessFromValues(headers, rows) };
}

// The same for the cells of an Excel sheet.
export function readMailboxSheet(cells: string[][]): ImportTable {
  const filled = cells.map((row) => row.map((cell) => cell.trim())).filter((row) => row.some(Boolean));
  if (!filled[0]?.some((cell) => ADDRESS.test(cell))) {
    const { headers, rows } = sheetToTable(filled);
    return { headers, rows, mapping: guessMapping(headers) };
  }
  const width = Math.max(...filled.map((row) => row.length));
  const used = Array.from({ length: width }, (_, at) => at).filter((at) => filled.some((row) => row[at]));
  // One column can still hold "address:password" lines.
  if (used.length === 1) return readMailboxTable(filled.map((row) => row[used[0]]).join("\n"));
  const headers = used.map((_, index) => String(index + 1));
  const rows = filled.map((row) => Object.fromEntries(used.map((at, index) => [headers[index], row[at] ?? ""])));
  return { headers, rows, mapping: guessFromValues(headers, rows) };
}

export type RowProblem =
  | "missing_email" | "invalid_email" | "duplicate" | "extra_cells" | "missing_password" | "name" | "port" | "security"
  | "servers" | "exists" | "signin_google" | "signin_microsoft" | "unsupported";
export type ImportSide = ServerSide & { username: string; password: string };
export type MailboxRow = { line: number; email: string; name: string; smtp: ImportSide; imap: ImportSide | null; spamFolder: string | null };
export type PreviewRow = { line: number; email: string; host: string; sendOnly: boolean } & ({ problem: RowProblem; row?: undefined } | { problem?: undefined; row: MailboxRow });
export type DomainFacts = { hosts: Record<string, MailHost>; existing: string[] };

export function parseSecurity(raw: string, port: number): Security | null {
  switch (raw.trim().toLowerCase()) {
    case "":
    case "tls":
    case "true":
    case "yes":
    case "1":
    case "on":
      return securityForPort(port);
    case "ssl":
    case "ssl/tls":
      return "ssl";
    case "starttls":
    case "start_tls":
    case "start-tls":
    case "false":
    case "no":
    case "0":
    case "off":
      return "starttls";
    default:
      return null;
  }
}

// File values win over the detected server; a missing port follows the security column, then the usual port.
function readSide(leg: "smtp" | "imap", get: (field: MailboxField) => string, found: ServerSide | null): ServerSide | "port" | "security" | null {
  const host = get(`${leg}_host`).toLowerCase() || found?.host;
  if (!host) return null;
  const rawPort = get(`${leg}_port`);
  const rawSecurity = get(`${leg}_security`);
  if (rawPort && (!/^\d{1,5}$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65535)) return "port";
  if (!rawPort && !rawSecurity && host === found?.host) return found;
  const usual = leg === "smtp" ? { ssl: 465, starttls: 587 } : { ssl: 993, starttls: 143 };
  const fallback = presetById("generic")?.[leg]?.port ?? usual.ssl;
  const named = rawSecurity ? parseSecurity(rawSecurity, fallback) : securityForPort(fallback);
  if (!named) return "security";
  const port = rawPort ? Number(rawPort) : usual[named];
  return { host, port, security: parseSecurity(rawSecurity, port) ?? named };
}

// Turns mapped cells into rows ready to connect, or the first problem found in each.
export function buildRows(rows: Record<string, string>[], mapping: MailboxMapping, facts: DomainFacts): PreviewRow[] {
  const column = new Map(Object.entries(mapping).filter(([, target]) => target !== "ignore").map(([header, target]) => [target as MailboxField, header]));
  const existing = new Set(facts.existing);
  const seen = new Set<string>();
  return rows.map((cells, index): PreviewRow => {
    const line = index + 1;
    const get = (field: MailboxField) => (cells[column.get(field) ?? ""] ?? "").trim();
    const email = importEmail(get("email"));
    const problem = (p: RowProblem, host = ""): PreviewRow => ({ line, email: email || get("email"), host, sendOnly: false, problem: p });
    if (!get("email")) return problem("missing_email");
    if (!email) return problem("invalid_email");
    if (seen.has(email)) return problem("duplicate");
    seen.add(email);
    if (existing.has(email)) return problem("exists");
    // A row wider than the header usually means an unquoted separator inside a password.
    const extra = (cells as Record<string, unknown>).__parsed_extra;
    if (Array.isArray(extra) && extra.some((cell) => String(cell).trim())) return problem("extra_cells");

    const domain = email.slice(email.lastIndexOf("@") + 1);
    const named = get("smtp_host");
    const host = (named && hostFromServer(named)) || (Object.hasOwn(facts.hosts, domain) ? facts.hosts[domain] : null);
    // Servers named in the file win over what the domain points at, unless they are Google's or Microsoft's own.
    if (host && host.kind !== "servers" && (!named || host.kind === "signin" && hostFromServer(named)?.kind === "signin")) {
      return host.kind === "signin" ? problem(`signin_${host.provider}`) : problem("unsupported", host.label);
    }
    const found = host?.kind === "servers" ? host : null;
    const smtp = readSide("smtp", get, found?.smtp ?? null);
    const imap = readSide("imap", get, found?.imap ?? null);
    if (smtp === "port" || imap === "port") return problem("port");
    if (smtp === "security" || imap === "security") return problem("security");
    if (!smtp) return problem("servers");

    const shared = get("app_password") || get("password");
    const smtpPassword = get("smtp_password") || shared || get("imap_password");
    if (!smtpPassword) return problem("missing_password");
    const name = get("name") || [get("first_name"), get("last_name")].filter(Boolean).join(" ") || nameFromEmail(email);
    if (!hasSafeNameContent(name.normalize("NFC"))) return problem("name");
    const smtpUser = get("smtp_username") || get("username") || email;
    return {
      line,
      email,
      host: found?.label ?? smtp.host,
      sendOnly: !imap,
      row: {
        line,
        email,
        name,
        smtp: { ...smtp, username: smtpUser, password: smtpPassword },
        imap: imap ? { ...imap, username: get("imap_username") || get("username") || smtpUser, password: get("imap_password") || shared || smtpPassword } : null,
        spamFolder: imap && imap.host === found?.imap.host ? found.spamFolder : null,
      },
    };
  });
}

// Example addresses only: one provider found by itself and one with its servers spelled out.
export function sampleCsv(delimiter = ","): string {
  const columns = ["email", "name", "password", "smtp_host", "smtp_port", "smtp_security", "imap_host", "imap_port", "imap_security"];
  return rowsToCsv(columns, [
    { email: "anna@example.com", name: "Anna Smith", password: "your-password" },
    { email: "peter@example.org", name: "Peter Jones", password: "your-password", smtp_host: "smtp.example.org", smtp_port: 465, smtp_security: "SSL", imap_host: "imap.example.org", imap_port: 993, imap_security: "SSL" },
  ], true, delimiter);
}
