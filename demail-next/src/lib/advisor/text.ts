import { tLabel, type Locale, type MessageKey, type Translate } from "@/lib/i18n";
import type { Finding, SettingChange } from "./rules";

// The one plain sentence and the measured numbers behind it, in the reader's language.
export function describeFinding(f: Finding, t: Translate, locale: Locale) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const vars: Record<string, string | number> = { name: f.name };
  for (const [key, value] of Object.entries(f.vars)) {
    vars[key] =
      key === "checked" ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(value))
      : key === "spf" || key === "dkim" || key === "dmarc" ? tLabel(t, "ds", String(value))
      : typeof value === "number" ? number.format(value)
      : value;
  }
  return { problem: t(`ad.${f.rule}.problem` as MessageKey, vars), numbers: t(`ad.${f.rule}.numbers` as MessageKey, vars), cta: t(`ad.${f.rule}.cta` as MessageKey) };
}

export const settingValue = (v: number | boolean, t: Translate) => (typeof v === "boolean" ? t(v ? "ad.on" : "ad.off") : String(v));
// Names the exact change a person was shown, so a fix is refused when the settings moved in between.
export const changeKey = (changes: SettingChange[]) => changes.map((c) => `${c.field}:${c.before}>${c.after}`).join(",");
