import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { READER_COOKIE, readerMarker } from "@/lib/tracking/reader";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (request.nextUrl.pathname === "/" &&
    (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) return response;
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(list) {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims verifies the ES256 session JWT locally (cached JWKS) and still refreshes an expired session, so no Auth round trip per page.
  const { data: claimsData } = await supabase.auth.getClaims();
  const data = { user: claimsData?.claims?.sub ? { id: claimsData.claims.sub } : null };
  const path = request.nextUrl.pathname;
  // Connect links reach the OAuth callbacks without a session; the route checks the session for member flows.
  const oauthCallback = path === "/app/mailboxes/connect/google/callback" || path === "/app/mailboxes/connect/microsoft/callback";
  const protectedPath = !oauthCallback && (path === "/app" || path.startsWith("/app/") || path === "/onboarding" || path.startsWith("/onboarding/"));
  if (!data.user && protectedPath) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (path !== "/app" || request.nextUrl.search) {
      url.searchParams.set("next", path + request.nextUrl.search);
    }
    return NextResponse.redirect(url);
  }
  // Own-read marker so webmail opens of sent mail in this browser are not counted; browsers that block third-party cookies send nothing.
  const secret = process.env.UNSUBSCRIBE_SECRET;
  if (data.user && secret && (path === "/app" || path.startsWith("/app/"))) {
    const marker = await readerMarker(secret);
    if (request.cookies.get(READER_COOKIE)?.value !== marker) {
      const local = request.nextUrl.hostname === "localhost" || request.nextUrl.hostname === "127.0.0.1";
      response.cookies.set(READER_COOKIE, marker, { httpOnly: true, secure: !local, sameSite: local ? "lax" : "none", maxAge: 30 * 86400, path: "/" });
    }
  }
  return response;
}
