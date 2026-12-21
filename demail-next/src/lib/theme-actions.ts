"use server";
import { cookies } from "next/headers";
import { isTheme, THEME_COOKIE } from "./theme";
// Setting a cookie in an action re-renders the page and its layouts, so the choice shows at once.
export async function setTheme(formData: FormData) {
  const theme = formData.get("theme");
  if (isTheme(theme)) {
    (await cookies()).set(THEME_COOKIE, theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
  }
}
