"use client";
import { useLocale } from "@/lib/i18n/client";
import { translateMessage } from "@/lib/i18n/messages";
// The answer of a server action, in the reader's language.
export function Message({ text }: { text: string }) {
  return translateMessage(useLocale(), text);
}
