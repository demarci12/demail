import { describe, expect, test } from "vitest";
import {
  cleanPath, cleanText, displayName, formPages, hostMatches, ipPrefix, isHttpsUrl, isPublicHostname, isSafeAnswer, isSafeCompany, isSafeName,
  normalizeHostname, normalizeRedirectUrl, parseFields, validateSubmission, type FormField,
} from "@/lib/input";

describe("cleanText", () => {
  test("drops control, bidi and zero-width characters", () => {
    expect(cleanText("a\u0000b\u200Bc\u202Ed\u007Fe", 50)).toBe("abcde");
  });
  test("single line mode turns newlines and tabs into one space", () => {
    expect(cleanText("a\n\n\tb\r\nc", 50)).toBe("a b c");
  });
  test("multiline keeps newlines and tabs but not other control characters", () => {
    expect(cleanText("a\nb\tc\u0001", 50, true)).toBe("a\nb\tc");
  });
  test("trims, cuts to max characters (not UTF-16 units) and trims again", () => {
    expect(cleanText("  hello world  ", 5)).toBe("hello");
    expect(cleanText("😀😀😀😀", 2)).toBe("😀😀");
  });
  test("null and undefined are empty, numbers become text", () => {
    expect(cleanText(null, 5)).toBe("");
    expect(cleanText(undefined, 5)).toBe("");
    expect(cleanText(42, 5)).toBe("42");
  });
  test("normalizes to NFC", () => {
    expect(cleanText("e\u0301", 5)).toBe("\u00e9");
  });
});

describe("name and answer rules", () => {
  test.each(["Ada Lovelace", "Zoë O'Neil", "Kovács Béla"])("name %s is safe", (n) => expect(isSafeName(n)).toBe(true));
  test.each(["visit acme.com", "ada@acme.com", "https://x", "www.x", "<b>Ada</b>", "Ada{{x}}", "evil。com", "a\u0301\u0302\u0303b"])("name %j is refused", (n) => expect(isSafeName(n)).toBe(false));
  test("company may hold a dot but not links or markup", () => {
    expect(isSafeCompany("Booking.com Ltd")).toBe(true);
    expect(isSafeCompany("see www.x")).toBe(false);
    expect(isSafeCompany("a@b")).toBe(false);
    expect(isSafeCompany("<script>")).toBe(false);
  });
  test("answer allows quotes and brackets but not tags, braces, links or hosts", () => {
    expect(isSafeAnswer(`He said "yes" [maybe]`)).toBe(true);
    for (const bad of ["<b>", "{{x}}", "a@b", "http://x", "go to acme.com"]) expect(isSafeAnswer(bad)).toBe(false);
  });
  test("displayName falls back for hostile or empty values", () => {
    expect(displayName("  Ada  ", "A team member")).toBe("Ada");
    expect(displayName("ada@acme.com", "A team member")).toBe("A team member");
    expect(displayName("", "A team member")).toBe("A team member");
    expect(displayName(null, "A team member")).toBe("A team member");
  });
});

describe("urls and hosts", () => {
  test("isHttpsUrl", () => {
    expect(isHttpsUrl("https://acme.com/a?b=1")).toBe(true);
    for (const bad of ["http://acme.com", "https://u:p@acme.com", "javascript:alert(1)", "", "not a url"]) expect(isHttpsUrl(bad)).toBe(false);
    expect(isHttpsUrl("https://acme.com/" + "a".repeat(600))).toBe(false);
  });
  test("isPublicHostname", () => {
    expect(isPublicHostname("shop.example.com")).toBe(true);
    for (const bad of ["localhost", "printer.local", "db.internal", "example", "a_b.com", "-a.com", "1.2.3.4", "Example.com", ""]) expect(isPublicHostname(bad)).toBe(false);
  });
  test("normalizeHostname accepts URLs and trailing dots", () => {
    expect(normalizeHostname("HTTPS://Shop.Example.com/path?x=1")).toBe("shop.example.com");
    expect(normalizeHostname("shop.example.com.")).toBe("shop.example.com");
    expect(normalizeHostname("http://localhost:3000")).toBeNull();
    expect(normalizeHostname(42)).toBeNull();
  });
  test("hostMatches matches the domain and subdomains only", () => {
    expect(hostMatches("a.acme.com", ["acme.com"])).toBe(true);
    expect(hostMatches("acme.com", ["acme.com"])).toBe(true);
    expect(hostMatches("notacme.com", ["acme.com"])).toBe(false);
  });
  test("cleanPath drops query and fragment and requires a slash", () => {
    expect(cleanPath("/pricing?x=1#top")).toBe("/pricing");
    expect(cleanPath("pricing")).toBeNull();
    expect(cleanPath(5)).toBeNull();
    expect(cleanPath("/" + "a".repeat(400))).toHaveLength(300);
  });
  test("normalizeRedirectUrl", () => {
    expect(normalizeRedirectUrl("https://acme.com/thanks")).toBe("https://acme.com/thanks");
    for (const bad of ["http://acme.com", "https://localhost/x", "https://acme.com:99999/", "", "javascript:alert(1)"]) expect(normalizeRedirectUrl(bad)).toBeNull();
  });
});

describe("ipPrefix", () => {
  test("IPv4 stays as it is", () => expect(ipPrefix("203.0.113.9")).toBe("203.0.113.9"));
  test("IPv4-mapped IPv6 becomes IPv4", () => expect(ipPrefix("::ffff:203.0.113.9")).toBe("203.0.113.9"));
  test("IPv6 is cut to its /64, however it is written", () => {
    const a = ipPrefix("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(a).toBe("2001:db8:1:2");
    expect(ipPrefix("2001:0DB8:0001:0002::1")).toBe(a);
    expect(ipPrefix("[2001:db8:1:2::1]")).toBe(a);
    expect(ipPrefix("2001:db8::1")).toBe("2001:db8:0:0");
  });
  test("missing address is none", () => {
    expect(ipPrefix(null)).toBe("none");
    expect(ipPrefix("  ")).toBe("none");
  });
});

const f = (over: Record<string, unknown>) => ({ key: "k", label: "L", type: "text", required: false, maps_to: "custom", ...over });
const EMAIL = f({ key: "email", label: "Email", type: "email", required: true, maps_to: "email" });

describe("parseFields", () => {
  test("accepts a form with exactly one required email field", () => {
    expect(parseFields([EMAIL, f({ key: "name", maps_to: "first_name" })])).toHaveLength(2);
  });
  test.each([
    ["not an array", "x"],
    ["empty", []],
    ["no email field", [f({})]],
    ["two email fields", [EMAIL, { ...EMAIL, key: "e2", maps_to: "custom" }, { ...EMAIL, key: "e3" }]],
    ["optional email", [{ ...EMAIL, required: false }]],
    ["email mapped on a text field", [EMAIL, f({ key: "e2", maps_to: "email" })]],
    ["duplicate key", [EMAIL, f({ key: "a" }), f({ key: "a" })]],
    ["bad key", [EMAIL, f({ key: "Bad Key" })]],
    ["same mapping twice", [EMAIL, f({ key: "a", maps_to: "company" }), f({ key: "b", maps_to: "company" })]],
    ["blank label", [EMAIL, f({ key: "a", label: "  " })]],
    ["unknown type", [EMAIL, f({ key: "a", type: "date" })]],
    ["select without options", [EMAIL, f({ key: "a", type: "select" })]],
    ["checkbox mapped to a contact field", [EMAIL, f({ key: "a", type: "checkbox", maps_to: "company" })]],
    ["file mapped to a contact field", [EMAIL, f({ key: "a", type: "file", maps_to: "custom" })]],
    ["four files", [EMAIL, ...[1, 2, 3, 4].map((i) => f({ key: `f${i}`, type: "file", maps_to: "none" }))]],
    ["21 fields", [EMAIL, ...Array.from({ length: 20 }, (_, i) => f({ key: `a${i}` }))]],
    ["null entry", [EMAIL, null]],
  ])("rejects %s", (_n, raw) => expect(parseFields(raw)).toBeNull());

  test("cleans labels and options, ignores page_break on the first field", () => {
    const out = parseFields([{ ...EMAIL, label: " Email\n", page_break: true }, f({ key: "s", type: "select", options: ["A\u200B", "B"], page_break: true })]);
    expect(out?.[0]).toMatchObject({ label: "Email" });
    expect(out?.[0].page_break).toBeUndefined();
    expect(out?.[1]).toMatchObject({ options: ["A", "B"], page_break: true });
  });
  test("formPages splits before page_break fields", () => {
    const fields = parseFields([EMAIL, f({ key: "a" }), f({ key: "b", page_break: true }), f({ key: "c" })]) as FormField[];
    expect(formPages(fields).map((p) => p.map((x) => x.key))).toEqual([["email", "a"], ["b", "c"]]);
    expect(formPages([])).toEqual([[]]);
  });
});

describe("validateSubmission", () => {
  const fields = parseFields([
    EMAIL,
    f({ key: "first", label: "First", maps_to: "first_name", required: true }),
    f({ key: "note", type: "textarea" }),
    f({ key: "plan", type: "select", options: ["Free", "Pro"] }),
    f({ key: "tel", type: "tel", maps_to: "phone" }),
    f({ key: "ok", type: "checkbox", maps_to: "custom" }),
  ]) as FormField[];
  const getter = (v: Record<string, string>) => (name: string) => v[name] ?? null;
  const good = { f_email: " Ada@Acme.com ", f_first: "Ada" };

  test("maps answers onto the contact", () => {
    const r = validateSubmission(fields, getter({ ...good, f_note: "hi\nthere", f_plan: "Pro", f_tel: "+36 1 234", f_ok: "on", consent: "on" }), true);
    expect(r).toMatchObject({
      ok: true,
      consented: true,
      contact: { email: "ada@acme.com", first_name: "Ada", phone: "+36 1 234", custom_fields: { note: "hi\nthere", plan: "Pro", ok: true } },
    });
  });
  test.each([
    ["missing required field", { f_email: "a@b.co" }, "invalid"],
    ["bad email", { ...good, f_email: "nope" }, "invalid"],
    ["option not on the list", { ...good, f_plan: "Enterprise" }, "invalid"],
    ["bad phone", { ...good, f_tel: "call me" }, "invalid"],
    ["link in a name", { ...good, f_first: "visit acme.com" }, "name"],
    ["overlong name", { ...good, f_first: "A".repeat(51) }, "name"],
    ["invisible character in a name", { ...good, f_first: "Ada\u200b" }, "name"],
    ["link in a free-text answer", { ...good, f_note: "see http://x.co" }, "link"],
  ])("refuses %s", (_n, values, error) => {
    expect(validateSubmission(fields, getter(values as Record<string, string>), false)).toEqual({ ok: false, error });
  });
  test("consent is required only when asked", () => {
    expect(validateSubmission(fields, getter(good), true)).toEqual({ ok: false, error: "consent" });
    expect(validateSubmission(fields, getter(good), false)).toMatchObject({ ok: true, consented: false });
  });
  test("an unchecked optional checkbox leaves no answer; a required one refuses", () => {
    const r = validateSubmission(fields, getter(good), false);
    expect(r.ok && "ok" in r.answers).toBe(false);
    const req = parseFields([EMAIL, f({ key: "tos", type: "checkbox", required: true })]) as FormField[];
    expect(validateSubmission(req, getter({ f_email: "a@b.co" }), false)).toEqual({ ok: false, error: "invalid" });
  });
});
