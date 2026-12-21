// Where one contact stands in one campaign, from its saved position among the campaign's steps.
// current_step is the position of the next step to run; wait and condition steps take a position but send nothing.
export type ProgressStep = { position: number; type: string };
export type Progress =
  | { kind: "next"; email: number; emails: number; at: string | null; held: "draft" | "paused" | null }
  | { kind: "done"; emails: number }
  | { kind: "stopped"; reason: "replied" | "bounced" | "moved" | null }
  | { kind: "failed" };

export function enrollmentProgress(
  e: { status: string; current_step: number; next_send_at: string | null; stopped_reason: string | null },
  campaignStatus: string,
  steps: ProgressStep[],
): Progress {
  const emails = steps.filter((s) => s.type === "email");
  if (e.status === "completed") return { kind: "done", emails: emails.length };
  if (e.status === "failed") return { kind: "failed" };
  if (e.status === "stopped") return { kind: "stopped", reason: e.stopped_reason === "replied" || e.stopped_reason === "bounced" || e.stopped_reason === "moved" ? e.stopped_reason : null };
  const sent = emails.filter((s) => s.position < e.current_step).length;
  if (sent >= emails.length) return { kind: "done", emails: emails.length };
  const held = campaignStatus === "draft" || campaignStatus === "paused" ? campaignStatus : null;
  return { kind: "next", email: sent + 1, emails: emails.length, at: held ? null : e.next_send_at, held };
}
