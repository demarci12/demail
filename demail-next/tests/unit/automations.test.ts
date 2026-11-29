import { describe, expect, test } from "vitest";
import { emptyGraph, parseGraph, type Graph } from "@/lib/automations/graph";
import { insertNode, removeNode, replaceNode, specFromFields } from "@/lib/automations/edit";
import { evalTest, loopGuardAllows, randomSplit, type ContactFacts } from "@/lib/automations/rules";

const LABEL = "11111111-1111-4111-8111-111111111111";
const contact: ContactFacts = { email: "a@x.example", first_name: "Ada", last_name: null, company: "Acme Ltd", phone: null, custom_fields: { plan: "pro" } };
const base = (nodes: unknown[], start: string | null) => ({ version: 1, trigger: { type: "contact_created" }, start, nodes });

describe("graph validation", () => {
  test("accepts a small valid graph", () => {
    const r = parseGraph(base([{ id: "a", kind: "action", action: { type: "add_label", label_id: LABEL }, next: "b" }, { id: "b", kind: "wait", minutes: 60, next: null }], "a"));
    expect(r.ok).toBe(true);
  });
  test("refuses a loop, a missing step, a wrong version and unknown keys", () => {
    expect(parseGraph(base([{ id: "a", kind: "wait", minutes: 5, next: "a" }], "a")).ok).toBe(false);
    expect(parseGraph(base([{ id: "a", kind: "wait", minutes: 5, next: "zz" }], "a")).ok).toBe(false);
    expect(parseGraph({ ...base([], null), version: 2 }).ok).toBe(false);
    expect(parseGraph(base([{ id: "a", kind: "wait", minutes: 5, next: null, extra: 1 }], "a")).ok).toBe(false);
    expect(parseGraph(base([{ id: "a", kind: "action", action: { type: "add_label", label_id: "nope" }, next: null }], "a")).ok).toBe(false);
  });
  test("bounds waits and the number of steps", () => {
    expect(parseGraph(base([{ id: "a", kind: "wait", minutes: 60 * 24 * 31, next: null }], "a")).ok).toBe(false);
    const many = Array.from({ length: 41 }, (_, i) => ({ id: `n${i}`, kind: "wait", minutes: 1, next: null }));
    expect(parseGraph(base(many, "n0")).ok).toBe(false);
  });
});

describe("editing", () => {
  const spec = (label: string) => specFromFields({ kind: "action", type: "add_label", label_id: label })!;
  test("insert keeps the old step after the new one, remove closes the gap and prunes branches", () => {
    let g: Graph = emptyGraph("contact_created");
    let r = insertNode(g, { from: "start" }, spec(LABEL));
    expect(r.ok).toBe(true);
    g = (r as { graph: Graph }).graph;
    const first = g.start!;
    r = insertNode(g, { from: "start" }, { kind: "wait", minutes: 10 });
    g = (r as { graph: Graph }).graph;
    expect(g.nodes).toHaveLength(2);
    expect(g.nodes.find((n) => n.id === g.start)?.kind).toBe("wait");
    r = removeNode(g, g.start!);
    g = (r as { graph: Graph }).graph;
    expect(g.start).toBe(first);
    expect(g.nodes).toHaveLength(1);
  });
  test("a condition keeps the old step on yes and replace keeps links", () => {
    let g = (insertNode(emptyGraph("contact_created"), { from: "start" }, spec(LABEL)) as { graph: Graph }).graph;
    const action = g.start!;
    g = (insertNode(g, { from: "start" }, { kind: "condition", test: { type: "random_split", percent: 50 } }) as { graph: Graph }).graph;
    const cond = g.nodes.find((n) => n.id === g.start)!;
    expect(cond.kind === "condition" && cond.yes === action && cond.no === null).toBe(true);
    const r = replaceNode(g, action, { kind: "wait", minutes: 5 });
    expect(r.ok && r.graph.nodes.some((n) => n.id === action && n.kind === "wait")).toBe(true);
  });
  test("incomplete form input gives no step", () => {
    expect(specFromFields({ kind: "wait", amount: "0", unit: "days" })).toBeNull();
    expect(specFromFields({ kind: "wait", amount: "2", unit: "days" })).toEqual({ kind: "wait", minutes: 2880 });
    expect(specFromFields({ kind: "other" })).toBeNull();
  });
});

describe("conditions", () => {
  const f = (op: string, field = "company", value?: string) => evalTest({ type: "field_compare", field, op: op as "eq", value }, contact);
  test("field compare reads columns and custom fields, ignoring case", () => {
    expect(f("eq", "company", "acme ltd")).toBe(true);
    expect(f("contains", "company", "ACME")).toBe(true);
    expect(f("neq", "company", "Other")).toBe(true);
    expect(f("empty", "phone")).toBe(true);
    expect(f("not_empty", "custom.plan")).toBe(true);
    expect(f("contains", "company", "")).toBe(false);
  });
  test("random split follows the percent", () => {
    expect(randomSplit(30, () => 0.29)).toBe(true);
    expect(randomSplit(30, () => 0.3)).toBe(false);
  });
});

describe("loop guard", () => {
  const now = new Date("2026-01-02T12:00:00Z");
  test("allows up to max runs in 24 hours", () => {
    const recent = [new Date("2026-01-02T01:00:00Z")];
    expect(loopGuardAllows(recent, 1, now)).toBe(false);
    expect(loopGuardAllows(recent, 2, now)).toBe(true);
    expect(loopGuardAllows([new Date("2026-01-01T11:00:00Z")], 1, now)).toBe(true);
  });
});
