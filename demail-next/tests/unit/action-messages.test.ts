import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { translateMessage } from "@/lib/i18n/messages";
import { messagesHu } from "@/lib/i18n/messages-hu";

// Every sentence written as plain text in the server actions of the app, with {} where a value goes.
function sentences() {
  const found = new Set<string>();
  const files = readdirSync("src/app/app", { recursive: true, encoding: "utf8" }).filter((f) => /actions\.ts$|connect\/\[provider\]\/.*route\.ts$/.test(f));
  for (const file of files) {
    const visit = (node: ts.Node) => {
      let text = "";
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
      else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((s) => "{}" + s.literal.text).join("");
      if (/^(\{\}|[A-Z0-9]).*\s.*[.!?]$/.test(text)) found.add(text);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(`src/app/app/${file}`, "utf8"), ts.ScriptTarget.Latest, true));
  }
  return [...found];
}
// Sent to the AI provider, not shown to people.
const NOT_SHOWN = ["Reply with the single word ready."];

describe("messages of server actions", () => {
  test("all have Hungarian", () => {
    const all = sentences();
    expect(all.length).toBeGreaterThan(300);
    expect(all.filter((m) => !NOT_SHOWN.includes(m) && !Object.hasOwn(messagesHu, m.replace(/\.$/, "")))).toEqual([]);
  });
  test("keep their values and use no dashes", () => {
    const count = (s: string) => s.split("{}").length;
    expect(Object.entries(messagesHu).filter(([en, hu]) => count(en) !== count(hu) || /[—–]/.test(hu)).map(([en]) => en)).toEqual([]);
  });
  test("are translated with their values, and other text is left alone", () => {
    expect(translateMessage("hu", "Step saved.")).toBe("A lépést mentettük.");
    expect(translateMessage("hu", "That address is on the suppression list")).toBe("Ez a cím szerepel a tiltólistán.");
    expect(translateMessage("hu", "Enrolled 3 of 10 contacts. Unsubscribed, suppressed and already enrolled contacts are skipped.")).toContain("3 / 10");
    expect(translateMessage("hu", "Test sent to a$&b@x.example.")).toBe("A tesztet elküldtük ide: a$&b@x.example.");
    expect(translateMessage("hu", "Something else")).toBe("Something else");
    expect(translateMessage("en", "Step saved.")).toBe("Step saved.");
  });
});
