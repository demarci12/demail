"use server";

import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/lib/org";
import { ApiError } from "@/lib/api/errors";
import { scopedDb } from "@/lib/api/scope";
import { filteredLabel, filteredLabelInput, previewId } from "@/lib/segments/filtered-label";

export async function reviewLabel(workspace: string, input: unknown, preview?: string) {
  const { org, supabase, canWrite } = await getOrgContext();
  if (org.id !== workspace || !canWrite) return { error: "contacts.labelDenied" } as const;
  const parsed = filteredLabelInput.safeParse(input);
  if (!parsed.success || (preview !== undefined && !previewId.safeParse(preview).success)) return { error: "contacts.badFilter" } as const;
  try {
    const result = await filteredLabel(scopedDb(supabase, org.id), parsed.data, preview);
    if (preview) revalidatePath("/app/contacts");
    return { result } as const;
  } catch (error) {
    if (error instanceof ApiError && error.status === 413) return { error: "contacts.labelLimit" } as const;
    if (error instanceof ApiError && error.status === 409) return { error: "contacts.labelStale" } as const;
    return { error: "contacts.unavailable" } as const;
  }
}
