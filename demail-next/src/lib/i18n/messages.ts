import type { Locale } from "./index";
import { messagesHu } from "./messages-hu";

const patterns = Object.entries(messagesHu).filter(([en]) => en.includes("{}")).map(([en, hu]) => ({
  match: new RegExp(`^${en.split("{}").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)")}\\.?$`),
  hu,
}));

// Actions answer in English; this gives the Hungarian of a known message and leaves any other text as it is.
export function translateMessage(locale: Locale, text: string): string {
  if (locale !== "hu") return text;
  const key = text.replace(/\.$/, "");
  if (Object.hasOwn(messagesHu, key)) return messagesHu[key];
  for (const { match, hu } of patterns) {
    const values = match.exec(text)?.slice(1);
    if (values) return hu.replace(/\{\}/g, () => values.shift() ?? "");
  }
  return text;
}
