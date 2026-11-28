import { openApiDocument } from "@/lib/api/openapi";
import { publicEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Public: describes the API, holds no workspace data.
export function GET() {
  return Response.json(openApiDocument(publicEnv().NEXT_PUBLIC_APP_URL));
}
