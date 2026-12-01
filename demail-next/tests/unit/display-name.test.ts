import { describe, expect, test } from "vitest";
import { contactCreate, contactUpdate } from "@/lib/api/schemas";
import { mapHubSpotContact } from "@/lib/crm/map";
import { cleanText, displayName, hasSafeNameContent, isSafeCompany, isSafeName, nameFromEmail, validateDisplayName } from "@/lib/input";

// Ported from internal/pkg/displayname: Link, Characters and NoLetter refusals.
describe("name rules (Go displayname)", () => {
  test.each(["Ada Lovelace", "Kovács Ádám", "Anne-Marie O'Neil", "Acme Inc.", "Dr. Who", "李小龍", "Zoë"])("accepts %s", (n) => expect(isSafeName(n)).toBe(true));
  test.each([
    ["an email address", "ada@example.com"],
    ["a scheme with slashes", "https://evil.test"],
    ["a bare scheme", "https:evil.test"],
    ["www", "www.evil.test"],
    ["a hostname", "acme.io"],
    ["a hostname with the ideographic full stop", "acme\u3002io"],
    ["a hostname with the full-width full stop", "acme\uFF0Eio"],
    ["markup", "<b>Ada</b>"],
    ["stacked combining marks", "Z\u0300\u0301\u0302\u0303\u0304algo"],
  ])("refuses %s", (_n, v) => expect(isSafeName(v)).toBe(false));
  test("a company may hold a dot, not links", () => {
    expect(isSafeCompany("Booking.com Ltd")).toBe(true);
    expect(isSafeCompany("see www.evil.test")).toBe(false);
  });
  test("displayName shows the fallback for a hostile stored value and cleans the rest", () => {
    expect(displayName("  Ada\u200b  Lovelace ", "A team member")).toBe("Ada Lovelace");
    expect(displayName("click evil.example", "A team member")).toBe("A team member");
    expect(displayName("", "Your workspace")).toBe("Your workspace");
  });
  test("cleanText collapses runs of Unicode space to one ASCII space", () => {
    expect(cleanText("A\u00a0\u2003 B", 50)).toBe("A B");
  });
});

describe("contextual Go displayname validation", () => {
  test("contact writes validate names and allow existing names to be cleared", () => {
    expect(contactCreate.parse({ email: "ada@example.com", first_name: " Zoe\u0308 " }).first_name).toBe("Zoë");
    expect(contactUpdate.safeParse({ first_name: "\nAda" }).success).toBe(false);
    expect(contactUpdate.safeParse({ first_name: "A".repeat(51) }).success).toBe(false);
    expect(contactUpdate.parse({ last_name: null })).toEqual({ last_name: null });
    expect(mapHubSpotContact({ email: "ada@example.com", firstname: "Ada", lastname: "example.com" }))
      .toMatchObject({ first_name: "Ada", last_name: null });
  });
  test("Link: a dotted IPv4 is refused", () => expect(isSafeName("192.168.1.1")).toBe(false));
  test("Link: a mailto, tel or javascript scheme followed by text is refused", () => {
    for (const v of ["mailto:bob", "tel:12345", "javascript:alert"]) expect(isSafeName(v)).toBe(false);
  });
  test("NoLetter: a person name requires a letter but a workspace name accepts digits", () => {
    expect(isSafeName("1234")).toBe(false);
    expect(isSafeName("!!!")).toBe(false);
    expect(validateDisplayName("1234", "workspace")).toBe("1234");
    expect(validateDisplayName("!!!", "workspace")).toBeNull();
  });
  test("generic sender names and labels can use digits or punctuation", () => {
    expect(hasSafeNameContent("1234")).toBe(true);
    expect(hasSafeNameContent("+++")).toBe(true);
  });
  test.each([
    ["person", 50],
    ["workspace", 64],
    ["heading", 60],
    ["message", 200],
  ] as const)("%s accepts %i normalized code points", (kind, limit) => {
    expect(validateDisplayName("𐐀".repeat(limit), kind)).toBe("𐐀".repeat(limit));
    expect(validateDisplayName("é".repeat(limit + 1), kind)).toBeNull();
  });
  test("normalizes eligible names without shortening them", () => {
    expect(validateDisplayName("  Zoe\u0308\u00a0\u2003 Smith  ", "person")).toBe("Zoë Smith");
    expect(validateDisplayName(" ", "person", true)).toBe("");
    expect(validateDisplayName(" ", "person")).toBeNull();
    expect(displayName("A".repeat(70), "Workspace")).toBe("A".repeat(70));
  });
  test.each(["\u200b", "\uE000", "\u2028", "\u2029", "\n", "\uFFFD", "\uD800"])("refuses prohibited characters on write (%j)", (character) => {
    expect(validateDisplayName(`Ada${character}Lovelace`, "person")).toBeNull();
    expect(validateDisplayName(`${character}Ada`, "person")).toBeNull();
  });
  test.each([
    ["john.smith@example.com", "john smith"],
    ["ada+tag@example.com", "ada"],
    ["google.com@example.com", "google com"],
    ["www.evil.com@x.io", "www evil com"],
    ["12345@example.com", ""],
    ["no-at-sign", ""],
    ["zoë_ana-marie@example.com", "zoë ana marie"],
    [`${"𐐀".repeat(55)}@example.com`, "𐐀".repeat(50)],
  ])("FromEmail derives a safe name from %s", (email, expected) => expect(nameFromEmail(email)).toBe(expected));
});
