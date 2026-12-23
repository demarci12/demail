import { describe, expect, test } from "vitest";
import { detect } from "@/lib/advisor/rules";
import { brokenCodes, copyIssues, placeholders } from "@/lib/copy-check";
import { campaignTemplates } from "@/lib/campaign-templates";
import { translator } from "@/lib/i18n";
import { templatePresets } from "@/lib/template-presets";

const kinds = (subject: string, body: string, first = true) => copyIssues({ subject, body, first }).map((x) => x.kind);

describe("email text checks", () => {
  test("finds codes that would be sent as typed, and leaves good ones alone", () => {
    expect(brokenCodes("Hi {{first_name|there}}", "About {{ company }} and {{opening_line|}}", null)).toEqual([]);
    expect(brokenCodes("Hi {{First Name}}, {{#if x}}", "{first_name}, {Hi|Hello} {{company")).toEqual(["{{#if x}}", "{first_name}", "{Hi|Hello}", "{{company"]);
    expect(brokenCodes("Hi first_name}}")).toEqual(["}}"]);
  });
  test("finds blanks left to fill in, and leaves ordinary text alone", () => {
    expect(placeholders("Quick question", "I work with teams like yours on xxx. Is XXXX on your list? TODO")).toEqual(["xxx", "XXXX", "TODO"]);
    expect(placeholders("Hi", "We help with [what you do]. Thanks, <your name>")).toEqual(["[what you do]", "<your name>"]);
    expect(placeholders("Hi {{first_name|there}}", "See [1] and [our guide](https://a.example). Sizes XL, XXL. Mail <a@b.example>. Exxxtra.")).toEqual([]);
  });
  test("needs two bulk phrases, at the start of a word, in either language", () => {
    expect(kinds("Hello", "I will contact now and then. It is guaranteed.")).toEqual([]);
    expect(kinds("Hello", "It is guaranteed. Act now.")).toEqual(["phrases"]);
    expect(kinds("Sürgős", "Kattintson ide a részletekért.")).toEqual(["phrases"]);
  });
  test("counts links once and only in the first email", () => {
    const body = "https://a.example https://a.example. https://b.example https://c.example";
    expect(kinds("Hello", body)).toEqual(["links"]);
    expect(kinds("Hello", body, false)).toEqual([]);
    expect(kinds("Hello", "https://a.example https://a.example. https://b.example")).toEqual([]);
  });
  test("notices a shouting subject but not a short name or a merge field", () => {
    expect(kinds("BIG NEWS TODAY", "Hi")).toEqual(["shouting"]);
    expect(kinds("Really!!", "Hi")).toEqual(["shouting"]);
    expect(kinds("NATO", "Hi")).toEqual([]);
    expect(kinds("A question for {{company}}", "Hi {{city}}")).toEqual([]);
  });
});

test("a running campaign with a broken code is reported once", () => {
  const campaign = { campaign_id: "c", name: "Spring", enrolled: 3, waiting: 2, senders: 1, sendable: 1, fed: false };
  const emails = [{ campaign_id: "c", subject: "Hi {name}", body_plain: "Hello" }, { campaign_id: "c", subject: "Hi {name}", body_plain: "{{x" }, { campaign_id: "other", subject: "{y}", body_plain: "" }];
  const found = detect({ mailboxes: [], imapIds: new Set(), deafIds: new Set(), mailboxStats: [], campaigns: [campaign], emails, domains: [], listings: [] }, new Date());
  expect(found.map((f) => [f.rule, f.vars.codes])).toEqual([["broken_code", "{name}, {{x"]]);
});

test("a found code is shown as typed", () => {
  expect(translator("en")("cc.code", { found: "{example} {name}", example: "{{first_name|there}}" })).toContain("typed: {example} {name}.");
});

test("the templates Demail offers pass its own checks", () => {
  for (const locale of ["en", "hu"] as const) {
    // Templates leave [blanks] on purpose; the builder refuses to go on until they are filled.
    const real = (x: { kind: string }) => x.kind !== "placeholder";
    for (const p of templatePresets(locale)) expect(copyIssues({ subject: p.subject, body: p.body, first: true }).filter(real), p.id).toEqual([]);
    for (const c of campaignTemplates(locale)) for (const [i, e] of c.emails.entries()) expect(copyIssues({ subject: e.subject, body: e.body, first: i === 0 }).filter(real), c.id).toEqual([]);
  }
});
