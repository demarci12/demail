import { cache } from "react";
import { customFieldNames } from "@/lib/merge";
import { getOrgContext } from "@/lib/org";
import { OPENING_LINE_FIELD } from "@/lib/research/field";
import { MergeInsert } from "./merge-insert";

// The newest contacts show which columns the last imports brought in; read once per page.
export const loadCustomFields = cache(async (): Promise<string[]> => {
  const { supabase, org } = await getOrgContext();
  const { data } = await supabase.from("contacts").select("custom_fields").eq("organization_id", org.id).neq("custom_fields", "{}")
    .order("created_at", { ascending: false }).limit(200);
  return customFieldNames(data ?? [], [OPENING_LINE_FIELD]);
});

export async function InsertFields() {
  return <MergeInsert custom={await loadCustomFields()} />;
}
