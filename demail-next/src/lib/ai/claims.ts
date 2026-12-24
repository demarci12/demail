// A lexical check catches invented figures. Presence in the brief does not prove a claim.
const metric = /(?:[$€£]\s*(?<![\d.,])\d{1,12}(?:[.,]\d{1,8}){0,3}|(?<![\d.,])\d{1,12}(?:[.,]\d{1,8}){0,3}\s*(?:%|×|x\b|USD\b|EUR\b|HUF\b|Ft\b|percent\b|százalék|customers?\b|clients?\b|ügyfél|meetings?\b))/giu;

export function figures(...texts: (string | null | undefined)[]) {
  const values = texts.flatMap(text => text?.replace(/https?:\/\/\S+/gi, " ").match(metric) ?? []);
  return [...new Set(values.map(value => value.toLowerCase().replace(/\s+/g, "")))];
}

export function unsupportedFigures(brief: string, drafts: { subject: string; body: string }[]) {
  const known = new Set(figures(brief));
  return figures(...drafts.flatMap(d => [d.subject, d.body])).filter(value => !known.has(value));
}
