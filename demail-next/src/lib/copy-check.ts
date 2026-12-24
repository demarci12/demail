import { figures } from "./ai/claims";
// Reads email text the way a recipient gets it. Kept short on purpose, as in Warmbly (internal/app/advisor/detect_copy.go): advice that fires on good writing gets ignored.
import { renderTemplate, SAMPLE_CONTACT, TOKEN } from "./merge";

export const MAX_FIRST_LINKS = 2;
const PHRASES = [
  "act now", "buy now", "click here", "congratulations", "credit card", "dear friend", "double your", "earn extra cash", "free trial", "guarantee", "limited time", "make money",
  "no obligation", "no strings attached", "once in a lifetime", "risk free", "special promotion", "this is not spam", "urgent", "winner", "100% free", "$$$",
  "kattintson ide", "kattints ide", "gratulálunk", "vásároljon most", "korlátozott ideig", "ne hagyja ki", "ne hagyd ki", "kötelezettség nélkül", "garantált", "ingyenes próba", "sürgős", "egyedülálló ajánlat", "100% ingyen",
];
const PATTERNS = PHRASES.map((phrase) => ({ phrase, re: new RegExp(`(?:^|[^\\p{L}\\p{N}])${phrase.replace(/[$]/g, "\\$&")}`, "iu") }));
// Only complete {{field}} and {{field|fallback}} codes are filled in; every other brace reaches the recipient as typed.
const LEFTOVER = /\{\{[^{}\n]{0,60}\}{0,2}|\{[^{}\n]{1,60}\}|\}\}/g;

// Blanks a template or a writer leaves to fill in later: xxx, TODO, [what you do], <your name>.
const BLANKS = /(?<![\p{L}\p{N}])(?:x{3,}|todo|tbd|fixme|lorem ipsum)(?![\p{L}\p{N}])|\[[^\]\n]*\p{L}[^\]\n]{0,40}\](?!\()|<\p{L}+(?: \p{L}+)+>/giu;

// Unfilled blanks that would be sent as typed, in first-seen order.
export function placeholders(...texts: (string | null | undefined)[]): string[] {
  const found = texts.flatMap((text) => (text ?? "").replace(/\{\{[^{}]*\}\}/g, " ").match(BLANKS) ?? []);
  return [...new Set(found.map((x) => x.trim()))];
}

export type CopyIssue =
  | { kind: "figures"; found: string }
  | { kind: "code"; found: string }
  | { kind: "placeholder"; found: string }
  | { kind: "phrases"; found: string }
  | { kind: "links"; n: number }
  | { kind: "shouting" };

// Codes that would be sent as literal text, in first-seen order.
export function brokenCodes(...texts: (string | null | undefined)[]): string[] {
  const found = texts.flatMap((text) => {
    // Filled with a brace-free value, so what a valid code leaves behind can never look broken.
    const filled = (text ?? "").replace(TOKEN, " ");
    return filled.match(LEFTOVER) ?? [];
  });
  return [...new Set(found.map((code) => code.trim()))];
}

const filled = (text: string) => {
  const names = [...text.matchAll(TOKEN)].map((m) => [m[1], "text"]);
  const out = renderTemplate(text, { ...Object.fromEntries(names), ...SAMPLE_CONTACT });
  return out.ok ? out.text : text;
};

export function copyIssues(email: { subject: string | null; body: string | null; first: boolean }): CopyIssue[] {
  const issues: CopyIssue[] = [];
  const claims = figures(email.subject, email.body);
  if (claims.length) issues.push({ kind: "figures", found: claims.slice(0, 5).join(", ") });
  const codes = brokenCodes(email.subject, email.body);
  if (codes.length > 0) issues.push({ kind: "code", found: codes.slice(0, 3).join(", ") });
  const blanks = placeholders(email.subject, email.body);
  if (blanks.length > 0) issues.push({ kind: "placeholder", found: blanks.slice(0, 3).join(", ") });
  const subject = filled(email.subject ?? "");
  const body = filled(email.body ?? "");
  const letters = subject.match(/\p{L}/gu)?.length ?? 0;
  const capitals = subject.match(/\p{Lu}/gu)?.length ?? 0;
  if ((letters >= 8 && capitals / letters > 0.7) || (subject.match(/!/g)?.length ?? 0) >= 2) issues.push({ kind: "shouting" });
  // One such phrase can be right; two or more read like bulk mail.
  const phrases = PATTERNS.filter((p) => p.re.test(`${subject}\n${body}`)).map((p) => p.phrase);
  if (phrases.length >= 2) issues.push({ kind: "phrases", found: phrases.slice(0, 4).join(", ") });
  // A later email may link to a case study; a first one should ask for a reply.
  const links = new Set((body.match(/https?:\/\/[^\s"'<>)]+/gi) ?? []).map((u) => u.replace(/[.,;:!?]+$/, "").toLowerCase()));
  if (email.first && links.size > MAX_FIRST_LINKS) issues.push({ kind: "links", n: links.size });
  return issues;
}
