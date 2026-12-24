import { z } from "zod";

// Batch metadata is separate from uploaded columns and never becomes a merge field.
const note = z.string().trim().min(1).max(160).regex(/^[^\p{Cc}]+$/u);
export const contactOrigin = z.strictObject({
  source: note,
  collected_on: z.iso.date().refine((day) => day <= new Date().toISOString().slice(0, 10), "Use a past or current date").optional(),
  country: z.string().trim().regex(/^[A-Za-z]{2}$/).toUpperCase().optional(),
  permission: z.enum(["review", "consent", "other"]),
  reference: note.optional(),
}).refine((record) => record.permission === "review" || !!record.reference, "Provide an evidence reference.");

export type ContactOrigin = z.infer<typeof contactOrigin>;
