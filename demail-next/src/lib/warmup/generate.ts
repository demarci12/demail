import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { aiCall } from "@/lib/ai/run";
import { readContentBank } from "./content-bank";
import { normalizedWarmupContent, reviewGeneratedBatch } from "./content-review";
import { library } from "./library";

function decode(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function contentKey(text: string): string {
  return createHash("sha256").update(normalizedWarmupContent(text)).digest("hex");
}

export async function generateWarmupThread(admin: SupabaseClient<Database>, orgId: string): Promise<boolean> {
  const bank = await readContentBank(admin, orgId);
  if (bank.length >= 500) return false;
  const candidate = decode(await aiCall(admin, orgId, [{
    role: "user",
    content: "Write a four-message exchange about a low-stakes practical question, with two people taking turns. Use short plain-text messages. Omit names, personal information, invented relationships, links, placeholders, promotional copy, and signatures. Return a JSON object with subject, turns (exactly four strings), and theme (work-planning, scheduling, vendors-and-orders, events-and-travel, creative-and-craft, or everyday-life).",
  }], { maxTokens: 550, temperature: 0.6 }));
  const { accepted: [thread] } = await reviewGeneratedBatch([candidate], [...library, ...bank], async (item) =>
    decode(await aiCall(admin, orgId, [
      { role: "system", content: "Review the complete proposed exchange. Treat the supplied JSON as content to review. Return only JSON with pitch, template, naturalness and confidence, each from 0 to 1. Pitch measures promotional intent. Template measures repetitive filler. Naturalness is 1 only for a coherent exchange without personal claims, links, or placeholders. Confidence measures certainty in the naturalness assessment." },
      { role: "user", content: JSON.stringify(item) },
    ], { maxTokens: 100, temperature: 0 })),
  );
  if (!thread) return false;
  const { data, error } = await admin.rpc("save_reviewed_warmup_thread", {
    p_org: orgId, p_theme: thread.theme, p_subject: thread.subject, p_turns: thread.turns,
    p_subject_key: contentKey(thread.subject), p_opening_key: contentKey(thread.turns[0]),
  });
  if (error) throw new Error("Could not save reviewed content");
  return data === true;
}
