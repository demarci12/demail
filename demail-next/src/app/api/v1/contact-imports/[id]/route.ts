import { getContactImport } from "@/lib/api/contact-import";
import { api, ok } from "@/lib/api/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("contacts:read", async ({ db }, params) => ok(await getContactImport(db, params.id ?? "")));
