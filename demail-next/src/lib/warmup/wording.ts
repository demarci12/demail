export const WARMUP_LIBRARY_FLOOR = 48;

const REFUSED: { pattern: RegExp; reason: string }[] = [
  { pattern: /warm[\s-]?up|warming\s+up/i, reason: "mentions warming" },
  {
    pattern: /\b(test|sample|dummy|placeholder)\s+(e-?mail|message)/i,
    reason: "describes itself as a test",
  },
  { pattern: /automated|auto-?generated/i, reason: "mentions automation" },
  { pattern: /generated\s+(by|message)/i, reason: "mentions generation" },
  { pattern: /simulat/i, reason: "mentions simulation" },
  { pattern: /diagnostic/i, reason: "mentions diagnostics" },
  { pattern: /hypothetical/i, reason: "mentions hypotheticals" },
  { pattern: /fictional/i, reason: "mentions fiction" },
  { pattern: /lorem\s+ipsum/i, reason: "contains filler text" },
  { pattern: /demail/i, reason: "mentions the product" },
  { pattern: /do\s+not\s+reply/i, reason: "carries a do-not-reply notice" },
  { pattern: /unsubscribe/i, reason: "mentions unsubscribing" },
  // Hungarian, with and without accents.
  { pattern: /(be|fel)meleg[ií]t/iu, reason: "mentions warming" },
  { pattern: /(teszt|pr[oó]ba|minta)[\s-]*(e-?mail|lev[eé]l|level|[uü]zenet)/iu, reason: "describes itself as a test" },
  { pattern: /automatikus|automatiz[aá]l/iu, reason: "mentions automation" },
  { pattern: /gener[aá]lt/iu, reason: "mentions generation" },
  { pattern: /szimul[aá]/iu, reason: "mentions simulation" },
  { pattern: /diagnosztik/iu, reason: "mentions diagnostics" },
  { pattern: /hipotetikus/iu, reason: "mentions hypotheticals" },
  { pattern: /kital[aá]lt|fikt[ií]v/iu, reason: "mentions fiction" },
  { pattern: /ne\s+v[aá]laszolj/iu, reason: "carries a do-not-reply notice" },
  { pattern: /leiratkoz/iu, reason: "mentions unsubscribing" },
];

export function validateWarmupWording(
  text: string,
): { ok: true } | { ok: false; reason: string } {
  for (const rule of REFUSED) {
    if (rule.pattern.test(text)) return { ok: false, reason: rule.reason };
  }
  return { ok: true };
}
