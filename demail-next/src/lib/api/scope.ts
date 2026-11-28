import type { SupabaseClient } from "@supabase/supabase-js";

export const API_TABLES = ["contacts", "labels", "contact_labels", "campaigns", "suppressed_recipients", "mailboxes"] as const;
export type ApiTable = (typeof API_TABLES)[number];

// The only way API code reaches the database: every statement is pinned to one workspace, and a row can never carry another organization_id.
export function scopedDb(client: SupabaseClient, orgId: string) {
  const pin = (row: Record<string, unknown>) => ({ ...row, organization_id: orgId });
  const unpin = (row: Record<string, unknown>) => {
    const { organization_id: _ignored, ...rest } = row;
    void _ignored;
    return rest;
  };
  return {
    select: (table: ApiTable, columns: string) => client.from(table).select(columns).eq("organization_id", orgId),
    insert: (table: ApiTable, row: Record<string, unknown>) => client.from(table).insert(pin(row)),
    update: (table: ApiTable, patch: Record<string, unknown>) => client.from(table).update(unpin(patch)).eq("organization_id", orgId),
    delete: (table: ApiTable) => client.from(table).delete().eq("organization_id", orgId),
  };
}
export type ScopedDb = ReturnType<typeof scopedDb>;
