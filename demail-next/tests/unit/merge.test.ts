import { describe, expect, test } from "vitest";
import { contactData, escapeHtml, renderTemplate, requiredFields, customFieldNames } from "@/lib/merge";

describe("renderTemplate", () => {
  test("fills fields and tolerates inner spaces", () => {
    expect(renderTemplate("Hi {{ first_name }} at {{company}}", { first_name: "Ada", company: "Acme" })).toEqual({ ok: true, text: "Hi Ada at Acme" });
  });
  test("an empty field uses its fallback", () => {
    expect(renderTemplate("Hi {{first_name|there}}", { first_name: "  " })).toEqual({ ok: true, text: "Hi there" });
    expect(renderTemplate("Hi {{first_name|}}!", {})).toEqual({ ok: true, text: "Hi !" });
  });
  test("an empty field without fallback is reported once and nothing is sent", () => {
    expect(renderTemplate("{{company}} {{company}} {{phone}}", { company: null })).toEqual({ ok: false, missing: ["company", "phone"] });
  });
  test("a present value beats the fallback", () => {
    expect(renderTemplate("{{company|your team}}", { company: "Acme" })).toEqual({ ok: true, text: "Acme" });
  });
  test("escape applies to values and fallbacks, not to the template", () => {
    const r = renderTemplate("<b>{{name}}</b> {{x|<i>}}", { name: "A&B" }, escapeHtml);
    expect(r).toEqual({ ok: true, text: "<b>A&amp;B</b> &lt;i&gt;" });
  });
  test("text that only looks like a token stays as it is", () => {
    expect(renderTemplate("{{}} {single} {{#if x}}", {})).toEqual({ ok: true, text: "{{}} {single} {{#if x}}" });
  });
  test("an imported column works under its own name, and an unknown one holds the email back", () => {
    const data = contactData({ email: "a@b.hu", first_name: "Anna", last_name: null, company: null, phone: null, custom_fields: { "Beosztás": "igazgató", "Job title": "CEO" } });
    expect(renderTemplate("{{ Beosztás }}, {{Job title|x}}, {{Város|Pécs}}", data)).toEqual({ ok: true, text: "igazgató, CEO, Pécs" });
    expect(renderTemplate("{{job title}}", data)).toEqual({ ok: false, missing: ["job title"] });
    expect(requiredFields("{{Beosztás}} {{Job title}} {{Város|Pécs}}")).toEqual(["Beosztás", "Job title"]);
  });
  test("a built-in field works however it is capitalised or spaced", () => {
    expect(renderTemplate("{{First Name}} {{COMPANY|you}}", { first_name: "Anna", company: null })).toEqual({ ok: true, text: "Anna you" });
    expect(requiredFields("{{First Name}} {{first_name}} {{last-name}}")).toEqual(["first_name", "last_name"]);
  });
  test("offers the custom fields contacts have, most used first, leaving out ones that cannot be written", () => {
    const contacts = [{ Város: "Pécs", opening_line: "x", "a|b": "1" }, { Beosztás: "CEO", Város: "Győr", Phone: "2", Üres: " " }].map((custom_fields) => ({ custom_fields }));
    expect(customFieldNames([...contacts, { custom_fields: null }], ["opening_line"])).toEqual(["Város", "Beosztás"]);
  });
  test("a value is never re-expanded", () => {
    expect(renderTemplate("{{a}}", { a: "{{b}}", b: "x" })).toEqual({ ok: true, text: "{{b}}" });
  });
});

describe("requiredFields", () => {
  test("lists tokens without fallback, once, in order", () => {
    expect(requiredFields("{{b}} {{a|x}} {{c}} {{b}}")).toEqual(["b", "c"]);
  });
  test("none for plain text", () => expect(requiredFields("hello")).toEqual([]));
});

describe("contactData", () => {
  const base = { email: "a@b.co", first_name: "Ada", last_name: null, company: null, phone: null };
  test("custom fields are extra keys but never override core fields", () => {
    const d = contactData({ ...base, custom_fields: { city: "Pest", email: "evil@x.co", n: 5 } });
    expect(d).toMatchObject({ city: "Pest", email: "a@b.co", first_name: "Ada" });
    expect(d.n).toBeUndefined();
  });
  test.each([null, [1, 2], "str"])("ignores custom_fields shaped %j", (cf) => {
    expect(contactData({ ...base, custom_fields: cf }).email).toBe("a@b.co");
  });
});

test("escapeHtml escapes the five characters", () => {
  expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});
