import { describe, expect, test } from "vitest";
import { cleanText, displayName, isSafeCompany, isSafeName } from "@/lib/input";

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

// Go displayname rules demail-next does not enforce yet; see docs/port-map/TEST_GAPS.md.
describe("gaps: display name", () => {
  test.fails("Link: a dotted IPv4 is refused", () => expect(isSafeName("192.168.1.1")).toBe(false));
  test.fails("Link: a mailto, tel or javascript scheme followed by text is refused", () => {
    for (const v of ["mailto:bob", "tel:12345", "javascript:alert"]) expect(isSafeName(v)).toBe(false);
  });
  test.fails("NoLetter: a person name made only of digits or punctuation is refused", () => {
    expect(isSafeName("1234")).toBe(false);
    expect(isSafeName("!!!")).toBe(false);
  });
  test.todo("Kind bounds: Person 50, Workspace 64, Heading 60, Message 200 characters, refusal TooLong with 400 invalid_name");
  test.todo("Characters: format (Cf), private use and line separator characters are refused, not silently dropped, on write");
  test.todo("FromEmail: the local part before + with . _ - turned into spaces, cut to 50, for names taken from an email address");
});
