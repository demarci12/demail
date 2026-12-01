import { z } from "zod";
import { validateWarmupWording } from "./wording";
import type { WarmupThread } from "./types";

const subject = z.string().trim().min(1).max(160).regex(/^[^\r\n\p{Cc}\p{Cf}]+$/u);
const turn = z.string().trim().min(1).max(1200);
const thread = z.object({
  theme: z.enum(["work-planning", "scheduling", "vendors-and-orders", "events-and-travel", "creative-and-craft", "everyday-life"]),
  subject,
  turns: z.tuple([turn, turn, turn, turn]),
}).strict();

const score = z.number().min(0).max(1);
export const threadJudgment = z.object({
  pitch: score,
  template: score,
  naturalness: score,
  confidence: score,
}).strict();

export function judgmentRejection(value: unknown): string | null {
  const parsed = threadJudgment.safeParse(value);
  if (!parsed.success) return "invalid judgment";
  const { pitch, template, naturalness, confidence } = parsed.data;
  if (pitch >= 0.60) return "contains a pitch";
  if (template >= 0.80) return "reads as filler";
  if (naturalness < 1 || confidence < 0.70) return "unnatural exchange";
  return null;
}

export function normalizedWarmupContent(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function readGeneratedThread(value: unknown): WarmupThread | null {
  const parsed = thread.safeParse(value);
  if (!parsed.success) return null;
  const item = parsed.data;
  return [item.subject, ...item.turns].every((text) =>
    !text.includes("{{") && !text.includes("}}") &&
    !/[\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\uFFFD]/u.test(text) &&
    !/\p{Cc}/u.test(text.replace(/[\n\t]/g, "")) &&
    !/(?:https?:|\bwww\.|[^\s@]+@[^\s@]+)/i.test(text) &&
    validateWarmupWording(text).ok) ? item : null;
}

export async function reviewGeneratedBatch(
  candidates: readonly unknown[],
  existing: readonly WarmupThread[],
  judge: (candidate: WarmupThread) => Promise<unknown>,
) {
  const subjects = new Set(existing.map((item) => normalizedWarmupContent(item.subject)));
  const openings = new Set(existing.map((item) => normalizedWarmupContent(item.turns[0])));
  const accepted: WarmupThread[] = [];
  let lintRejected = 0;
  let reviewRejected = 0;
  for (const candidate of candidates) {
    const item = readGeneratedThread(candidate);
    if (!item) {
      lintRejected++;
      continue;
    }
    const subjectKey = normalizedWarmupContent(item.subject);
    const openingKey = normalizedWarmupContent(item.turns[0]);
    if (subjects.has(subjectKey) || openings.has(openingKey)) {
      lintRejected++;
      continue;
    }
    if (judgmentRejection(await judge(item))) {
      reviewRejected++;
      continue;
    }
    subjects.add(subjectKey);
    openings.add(openingKey);
    accepted.push(item);
  }
  return { accepted, lintRejected, reviewRejected };
}
