import { randomBytes } from "node:crypto";
import { validateWarmupWording } from "./wording";
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
export const MAX_FILTER_TAG_LENGTH = 40;

export function parseFilterTag(raw: FormDataEntryValue | null) {
  if (raw === null) return { ok: true, tag: "" } as const;
  const tag = typeof raw === "string" ? raw.trim().replace(/\s+/gu, " ") : null;
  if (tag === "" || (tag && tag.length >= 6 && tag.length <= MAX_FILTER_TAG_LENGTH &&
    /^[A-Za-z0-9 _-]+$/.test(tag) && validateWarmupWording(tag).ok)) {
    return { ok: true, tag } as const;
  }
  return { ok: false, code: "invalid_filter_tag" } as const;
}

// A per-mailbox marker the owner can filter on, `dm-` plus 8 base32 characters.
export function newFilterTag(): string {
  let tag: string;
  do {
    tag = "dm-" + Array.from(randomBytes(8), (b) => ALPHABET[b & 31]).join("");
  } while (!validateWarmupWording(tag).ok);
  return tag;
}
