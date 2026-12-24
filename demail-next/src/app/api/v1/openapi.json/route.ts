import { openApiDocument } from "@/lib/api/openapi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Public: describes the API, holds no workspace data.
export function GET() {
  const revision = process.env.DEMAIL_RELEASE_SHA || process.env.VERCEL_GIT_COMMIT_SHA || "";
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (/^[0-9a-f]{9,40}$/i.test(revision)) headers.set("X-Demail-Revision", revision);
  return Response.json(openApiDocument(process.env.NEXT_PUBLIC_APP_URL?.trim() || "/"), { headers });
}
