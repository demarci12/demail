import { openApiDocument } from "@/lib/api/openapi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Public: describes the API, holds no workspace data.
export function GET() {
  return Response.json(openApiDocument(process.env.NEXT_PUBLIC_APP_URL?.trim() || "/"));
}
