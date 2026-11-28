import { describe, expect, test } from "vitest";
import { en } from "@/lib/i18n/en";
import { hu } from "@/lib/i18n/hu";
import { fromAcceptLanguage, isLocale, tLabel, translator } from "@/lib/i18n";

const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
const huMap = hu as Record<string, string>;

describe("catalogs", () => {
  test("every English key exists in Hungarian", () => expect(Object.keys(en).filter((k) => !(k in hu))).toEqual([]));
  test("Hungarian has no key English does not know", () => expect(Object.keys(hu).filter((k) => !(k in en))).toEqual([]));
  test("placeholders match between languages", () => {
    expect(Object.keys(en).filter((k) => k in hu && vars(en[k as keyof typeof en]) !== vars(huMap[k]))).toEqual([]);
  });
  test("no dashes used as punctuation in any text", () => {
    const bad = [...Object.entries(en), ...Object.entries(hu)].filter(([, v]) => /[—–]/.test(v as string)).map(([k]) => k);
    expect(bad).toEqual([]);
  });
});

describe("translator", () => {
  test("fills placeholders and leaves unknown ones", () => {
    const t = translator("en");
    const key = Object.keys(en).find((k) => /\{\w+\}/.test(en[k as keyof typeof en])) as keyof typeof en;
    const name = /\{(\w+)\}/.exec(en[key])?.[1] as string;
    expect(t(key, { [name]: "Ada" })).toContain("Ada");
    expect(t(key)).toBe(en[key]);
  });
  test("Hungarian differs from English for a translated key", () => {
    const key = Object.keys(huMap).find((k) => huMap[k] !== en[k as keyof typeof en]) as keyof typeof en;
    expect(translator("hu")(key)).toBe(huMap[key]);
  });
});

test("fromAcceptLanguage picks the first supported language", () => {
  expect(fromAcceptLanguage("hu-HU,hu;q=0.9,en;q=0.8")).toBe("hu");
  expect(fromAcceptLanguage("de,fr;q=0.8,en;q=0.5")).toBe("en");
  expect(fromAcceptLanguage("de, hu")).toBe("hu");
  expect(fromAcceptLanguage(null)).toBe("en");
  expect(fromAcceptLanguage("")).toBe("en");
});
test("isLocale", () => {
  expect(isLocale("hu")).toBe(true);
  expect(isLocale("de")).toBe(false);
  expect(isLocale(undefined)).toBe(false);
});
test("tLabel shows an unknown value as it is", () => {
  expect(tLabel(translator("en"), "nonexistent.prefix", "weird_value")).toBe("weird_value");
});
