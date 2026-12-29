import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { ScopedDb } from "@/lib/api/scope";
import { filtersToRules, rulesOrNull } from "./filters";

export const contactFilters = z.strictObject({
  segment: z.uuid().optional(),
  label: z.uuid().optional(),
  subscribed: z.enum(["yes","no"]).optional(),
  verify: z.enum(["valid","risky","invalid","unknown","unverified"]).optional(),
  company: z.string().trim().min(1).max(200).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});
export const filteredLabelInput = z.strictObject({
  filters: contactFilters.refine(f => Object.keys(f).length > 0, "Provide at least one filter."),
  label_id: z.uuid(),
  operation: z.enum(["add","remove"]),
  exclude: z.array(z.uuid()).max(1000).optional(),
});
export const previewId = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.number().int().min(0).max(1000);
const result = z.strictObject({ matched: count, selected: count, would_change: count, changed: count, preview_id: previewId });
export type FilteredLabelResult = z.infer<typeof result>;

export async function filteredLabel(db: Pick<ScopedDb,"filteredLabel">, input: z.infer<typeof filteredLabelInput>, preview?: string) {
  const { filters, operation, label_id, exclude } = input;
  const { data, error } = await db.filteredLabel({
    p_label: label_id, p_assign: operation === "add", p_rules: rulesOrNull(filtersToRules(filters)),
    p_segment: filters.segment ?? null, p_q: filters.q ?? null, p_exclude: exclude ?? [], p_preview: preview ?? null,
  });
  if (error?.code === "PT413") throw new ApiError(413,"invalid_request","Narrow the filter to 1,000 contacts or fewer.");
  if (error?.code === "PT409" || error?.code === "PT404") throw new ApiError(409,"conflict","Selection or label changed. Preview again.");
  const checked = result.safeParse(data);
  if (error || !checked.success) throw new ApiError(500,"internal","Could not verify the label operation.");
  return checked.data;
}
