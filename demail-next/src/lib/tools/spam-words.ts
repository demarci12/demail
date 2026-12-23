// Conservative list of words and phrases that commonly trigger spam filters.
// Source: compiled from public deliverability guides and filter documentation.
// Content was assembled for compliance and deliverability purposes.

export const SPAM_WORDS: readonly string[] = [
  "act now", "apply now", "as seen on", "be your own boss", "billion", "buy direct",
  "call free", "call now", "cash bonus", "cash out", "check or money order", "claim now",
  "click here", "collect child support", "compare rates", "congratulations", "cost",
  "credit card offers", "dear friend", "deals", "dear email", "do it today",
  "don't delete", "double your", "earn money", "extra cash", "fast cash",
  "financial freedom", "free access", "free consultation", "free gift", "free hosting",
  "free info", "free investment", "free leads", "free membership", "free money",
  "free offer", "free preview", "free prize", "free quote", "free sample",
  "free trial", "free website", "freedom", "get it now", "get out of debt",
  "get paid", "get started now", "gift certificate", "give it away", "great offer",
  "guarantee", "have been selected", "home based", "home employment", "income from home",
  "increase sales", "increase traffic", "investment decision", "join millions",
  "lose weight", "lower rates", "lowest price", "make money", "meet singles",
  "member", "million dollars", "miracle", "money back", "money making",
  "mortgage", "multi level marketing", "no cost", "no fees", "no gimmick",
  "no hidden costs", "no nonsense", "no obligation", "no questions asked",
  "no strings attached", "not junk", "now only", "offer expires",
  "once in a lifetime", "online degree", "online pharmacy", "open immediately",
  "opportunity", "order now", "order today", "outstanding values", "per month",
  "please read", "potential earnings", "pre-approved", "promise you",
  "pure profit", "real thing", "refinance", "removal instructions",
  "reverses any", "risk free", "satisfaction guaranteed", "save big money",
  "save up to", "score", "serious cash", "special promotion", "stop snoring",
  "subject to cash", "take action", "terms and conditions", "the best rates",
  "time limited", "trial offer", "unlimited", "unsecured credit",
  "urgent", "while supplies last", "while you sleep", "winner", "work at home",
  "work from home", "you are a winner", "you've been selected",
];

// Returns the spam words found in the text, case-insensitive.
export function checkSpamWords(text: string): string[] {
  const lower = text.toLowerCase();
  return SPAM_WORDS.filter((w) => lower.includes(w));
}
