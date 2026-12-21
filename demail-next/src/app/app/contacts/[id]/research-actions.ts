"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { MessageKey } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { cleanText, isSafeAnswer } from "@/lib/input";
import { getOrgContext } from "@/lib/org";
import { MAX_LINE } from "@/lib/research/check";
import { queueResearch } from "@/lib/research/queue";

async function back(id: string, kind: "rs_error" | "rs_msg", key: MessageKey, vars?: Record<string, number>): Promise<never> {
  revalidatePath(`/app/contacts/${id}`);
  return redirect(`/app/contacts/${id}?${kind}=${encodeURIComponent((await getT())(key, vars))}#research`);
}

export async function researchContact(id: string) {
  const ctx = await getOrgContext();
  if (!z.uuid().safeParse(id).success) return redirect("/app/contacts");
  const out = await queueResearch(ctx, [id], true);
  // The card itself shows that the run has started.
  if (out.ok) {
    revalidatePath(`/app/contacts/${id}`);
    return redirect(`/app/contacts/${id}#research`);
  }
  return back(id, "rs_error", out.key, out.vars);
}

// Approves the text in the box as the contact's opening line. An empty box removes the line.
export async function saveOpeningLine(id: string, expected: string, formData: FormData) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!z.uuid().safeParse(id).success) return redirect("/app/contacts");
  if (!canWrite) return back(id, "rs_error", "rs.errWrite");
  const raw = String(formData.get("line") ?? "");
  const line = cleanText(raw, 1000);
  if (line.length > MAX_LINE) return back(id, "rs_error", "rs.errLong");
  if (line && !isSafeAnswer(line)) return back(id, "rs_error", "rs.errLine");
  const { data, error } = await supabase.rpc("set_contact_opening_line", { p_org: org.id, p_contact: id, p_line: line, p_expected: expected });
  if (error) return back(id, "rs_error", error.code === "PGRST202" ? "rs.migration" : "rs.errSave");
  if (!data) return back(id, "rs_error", "rs.errChanged");
  return back(id, "rs_msg", line ? "rs.lineSaved" : "rs.lineRemoved");
}
