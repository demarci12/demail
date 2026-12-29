import { describe, expect, test } from "vitest";
import { parseAddress, staticChecks, suggestDomain } from "@/lib/verify/syntax";

describe("parseAddress", () => {
  test.each(["ada@acme.com", "  Ada.Lovelace+news@Sub.Acme.co.uk ", "a_b-c@xn--bcher-kva.example"])("accepts %s", (a) => {
    expect(parseAddress(a)).not.toBeNull();
  });

  test.each([
    ["no at sign", "ada.acme.com"],
    ["empty local part", "@acme.com"],
    ["no dot in domain", "ada@localhost"],
    ["double dot in local part", "a..b@acme.com"],
    ["leading dot in local part", ".a@acme.com"],
    ["trailing dot in local part", "a.@acme.com"],
    ["space inside", "a b@acme.com"],
    ["numeric top level", "a@acme.123"],
    ["label starting with a hyphen", "a@-acme.com"],
    ["local part over 64 characters", `${"a".repeat(65)}@acme.com`],
    ["address over 254 characters", `a@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.${"e".repeat(63)}.com`],
    ["too short", "a@"],
  ])("rejects %s", (_n, a) => expect(parseAddress(a)).toBeNull());

  test("lowercases and trims the domain only", () => {
    expect(parseAddress("  Ada@ACME.com ")).toEqual({ local: "Ada", domain: "acme.com" });
  });

  test("splits on the last at sign", () => {
    expect(parseAddress('"a@b"@acme.com')).toBeNull();
  });
});

describe("suggestDomain", () => {
  test("fixes known misspellings", () => expect(suggestDomain("gmial.com")).toBe("gmail.com"));
  test("catches a one character slip of a big provider", () => expect(suggestDomain("outlok.com")).toBe("outlook.com"));
  test("leaves the real provider alone", () => expect(suggestDomain("gmail.com")).toBeNull());
  test("leaves an unrelated domain alone", () => expect(suggestDomain("acme.com")).toBeNull());
});

describe("staticChecks", () => {
  test("a plain business address is valid", () => {
    const { result } = staticChecks("ada@acme.com");
    expect(result).toMatchObject({ status: "valid", reason: null, suggestion: null });
  });
  test("bad syntax is invalid with no parse", () => {
    const r = staticChecks("nope");
    expect(r.parsed).toBeNull();
    expect(r.result).toMatchObject({ status: "invalid", reason: "syntax" });
  });
  test("a disposable domain is invalid", () => {
    expect(staticChecks("x@mailinator.com").result).toMatchObject({ status: "invalid", reason: "disposable" });
  });
  test("a role address is risky and flagged, also with a plus tag", () => {
    for (const a of ["info@acme.com", "INFO+sales@acme.com"]) {
      expect(staticChecks(a).result).toMatchObject({ status: "risky", reason: "role", flags: ["role"] });
    }
  });
  test("a free provider is flagged but valid", () => {
    expect(staticChecks("ada@gmail.com").result).toMatchObject({ status: "valid", flags: ["free"] });
  });
  test("a typo is risky and suggests the fixed address", () => {
    expect(staticChecks("ada@gmial.com").result).toMatchObject({ status: "risky", reason: "typo", suggestion: "ada@gmail.com" });
  });
});

test("rejects URL-style hosts before IDN conversion and preserves legitimate IDNs", () => {
  for (const host of ["example.org/path","example.org?x","example.org#x","%65xample.org","exa\tmple.org"]) {
    expect(parseAddress("a@"+host)).toBeNull();
  }
  expect(parseAddress("a@bücher.example")?.domain).toBe("xn--bcher-kva.example");
});

test("suggestions cover insertions, deletions, substitutions and adjacent swaps", () => {
  for (const host of ["gmail.comz","gmail.co","gmajl.com","gamil.com","gmaill.com","gmail.cmo"]) {
    expect(suggestDomain(host)).toBe("gmail.com");
  }
  expect(suggestDomain("gmaixxcom")).toBeNull();
});
