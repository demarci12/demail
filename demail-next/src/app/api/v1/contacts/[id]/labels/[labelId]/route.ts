import { api } from "@/lib/api/handler";
import { changeContactLabel } from "@/lib/api/labels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = api("contacts:write", ({ db }, params) => changeContactLabel(db, params.id, params.labelId, true));
export const DELETE = api("contacts:write", ({ db }, params) => changeContactLabel(db, params.id, params.labelId, false));
