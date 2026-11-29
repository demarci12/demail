// Lead score 0 to 100 from what is known about a lead. Pure, no imports.
export type EmailStatus = "valid" | "risky" | "invalid" | "unknown" | null;
export type ScoreInput = { email: string | null; emailStatus: EmailStatus; phone: string | null; siteStatus: string; categoryMatch: boolean };

export const SCORE_WEIGHTS = { email: 30, emailValid: 25, phone: 15, site: 15, category: 15 } as const;

export function scoreLead(l: ScoreInput): number {
  let s = 0;
  const usable = !!l.email && l.emailStatus !== "invalid";
  if (usable) s += SCORE_WEIGHTS.email;
  if (usable && l.emailStatus === "valid") s += SCORE_WEIGHTS.emailValid;
  else if (usable && l.emailStatus === "risky") s += Math.round(SCORE_WEIGHTS.emailValid / 2);
  if (l.phone) s += SCORE_WEIGHTS.phone;
  if (l.siteStatus === "ok") s += SCORE_WEIGHTS.site;
  if (l.categoryMatch) s += SCORE_WEIGHTS.category;
  return s;
}

export type Reach = "verified_email" | "email" | "phone" | "none";
export function reachability(l: Pick<ScoreInput, "email" | "emailStatus" | "phone">): Reach {
  if (l.email && l.emailStatus !== "invalid") return l.emailStatus === "valid" ? "verified_email" : "email";
  return l.phone ? "phone" : "none";
}
