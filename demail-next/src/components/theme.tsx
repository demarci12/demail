import "server-only";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { Monitor, Moon, Sun } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { isTheme, THEME_COOKIE, THEMES, type Theme } from "@/lib/theme";
import { setTheme } from "@/lib/theme-actions";

async function getTheme(): Promise<Theme> {
  const saved = (await cookies()).get(THEME_COOKIE)?.value;
  return isTheme(saved) ? saved : "light";
}

// Opts a page into the saved theme; globals.css reads the attribute. Pages without it (reports, forms, unsubscribe, connect) stay light.
export async function ThemeScope({ children }: { children: ReactNode }) {
  return <div data-theme={await getTheme()} className="contents">{children}</div>;
}

const ICONS = { light: Sun, dark: Moon, system: Monitor };

export async function ThemeChoice({ labelledBy }: { labelledBy: string }) {
  const [current, t] = await Promise.all([getTheme(), getT()]);
  return (
    <form action={setTheme} role="group" aria-labelledby={labelledBy} className="grid grid-cols-3 gap-2 sm:max-w-sm">
      {THEMES.map((theme) => {
        const Icon = ICONS[theme];
        const active = theme === current;
        return (
          <button key={theme} type="submit" name="theme" value={theme} aria-pressed={active}
            className={`flex flex-col items-center gap-1.5 rounded-md border px-3 py-3 text-[12.5px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${active ? "border-sky-400 bg-sky-50 font-medium text-sky-800" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"}`}>
            <Icon aria-hidden="true" className="size-4" />
            {t(`pf.theme.${theme}`)}
          </button>
        );
      })}
    </form>
  );
}
