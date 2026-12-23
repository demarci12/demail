import "server-only";
import type { AiMessage } from "@/lib/ai/provider";
import { aiEnv } from "@/lib/env";
import { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL } from "@/lib/ai/shared";
import { chatComplete } from "@/lib/ai/provider";

// Returns null when no AI is configured instance-wide; callers skip gracefully.
function instanceAiConfig() {
  const env = aiEnv();
  if (!env.AI_API_KEY) return null;
  return {
    apiKey: env.AI_API_KEY,
    baseUrl: env.AI_BASE_URL ?? DEFAULT_AI_BASE_URL,
    model: env.AI_MODEL ?? DEFAULT_AI_MODEL,
    // Public tools endpoint: skip SSRF check; instance operator controls the base URL.
    checkHost: false,
  };
}

function subjectMessages(brief: string): AiMessage[] {
  return [
    {
      role: "system",
      content: [
        "You write cold email subject lines. Keep each under 50 characters.",
        "No clickbait, no all-caps words, no excessive punctuation.",
        "Return exactly 3 options as a JSON array of strings: [\"subject 1\", \"subject 2\", \"subject 3\"].",
      ].join(" "),
    },
    { role: "user", content: `Brief: ${brief.slice(0, 500)}` },
  ];
}

function followUpMessages(context: string): AiMessage[] {
  return [
    {
      role: "system",
      content: [
        "You write one short cold follow-up email. Under 80 words.",
        "Plain text only. No hype, no guarantees, no fake urgency.",
        "Return only the email body as plain text with no subject line.",
      ].join(" "),
    },
    { role: "user", content: `Context: ${context.slice(0, 500)}` },
  ];
}

type AiResult = { ok: true; output: string } | { ok: false; message: string };

async function runAi(messages: AiMessage[]): Promise<AiResult> {
  const cfg = instanceAiConfig();
  if (!cfg) return { ok: false, message: "AI is not configured on this instance." };
  try {
    const { text } = await chatComplete(cfg, messages, { maxTokens: 400, temperature: 0.7 });
    return { ok: true, output: text };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "AI request failed." };
  }
}

export async function generateSubjectLines(brief: string): Promise<AiResult & { subjects?: string[] }> {
  const result = await runAi(subjectMessages(brief));
  if (!result.ok) return result;
  try {
    const parsed = JSON.parse(result.output);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const subjects = parsed.filter((s): s is string => typeof s === "string").slice(0, 5);
      if (subjects.length > 0) return { ok: true, output: result.output, subjects };
    }
  } catch {
    // Fall through: return raw output.
  }
  return { ok: true, output: result.output, subjects: [result.output.trim()] };
}

export async function generateFollowUp(context: string): Promise<AiResult> {
  return runAi(followUpMessages(context));
}
