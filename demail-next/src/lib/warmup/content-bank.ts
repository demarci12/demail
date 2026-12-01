import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { readGeneratedThread } from "./content-review";
import type { LibraryThread } from "./library";

type Admin = SupabaseClient<Database>;
type BankEntry = Pick<Database["public"]["Tables"]["warmup_content_bank"]["Row"], "id" | "theme" | "subject" | "turns">;
const GENERATED_KEY = /^ai:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

function libraryEntry({ id, theme, subject, turns }: BankEntry): LibraryThread | null {
  const thread = readGeneratedThread({ theme, subject, turns });
  return thread && { ...thread, key: `ai:${id}` };
}

export async function readContentBank(admin: Admin, orgId: string): Promise<LibraryThread[]> {
  const { data, error } = await admin.from("warmup_content_bank").select("id, theme, subject, turns")
    .eq("organization_id", orgId).limit(500);
  if (error) throw new Error("Could not read the generated warmup bank");
  return (data ?? []).flatMap((row) => {
    const entry = libraryEntry(row);
    return entry ? [entry] : [];
  });
}

export async function findGeneratedThread(admin: Admin, orgId: string, key: string): Promise<LibraryThread | null> {
  const id = GENERATED_KEY.exec(key)?.[1];
  if (!id) return null;
  const { data, error } = await admin.from("warmup_content_bank").select("id, theme, subject, turns")
    .eq("organization_id", orgId).eq("id", id).maybeSingle();
  if (error) throw new Error("Could not read the generated warmup thread");
  return data ? libraryEntry(data) : null;
}
