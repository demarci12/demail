import { randomBytes } from "node:crypto";
import { parseGraph, type Graph, type Node } from "./graph";

export type Slot = { from: string; branch?: "next" | "yes" | "no" };

const newId = () => randomBytes(5).toString("hex");
const copy = (g: Graph): Graph => structuredClone(g);

function getSlot(g: Graph, slot: Slot): string | null {
  if (slot.from === "start") return g.start;
  const n = g.nodes.find((x) => x.id === slot.from);
  if (!n) throw new Error("Step not found");
  if (n.kind === "condition") return slot.branch === "yes" ? n.yes : slot.branch === "no" ? n.no : null;
  return n.next;
}
function setSlot(g: Graph, slot: Slot, to: string | null) {
  if (slot.from === "start") {
    g.start = to;
    return;
  }
  const n = g.nodes.find((x) => x.id === slot.from);
  if (!n) throw new Error("Step not found");
  if (n.kind === "condition") {
    if (slot.branch === "yes") n.yes = to;
    else n.no = to;
  } else n.next = to;
}

// Drops every step no path from the start reaches.
export function prune(g: Graph): Graph {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const walk = (id: string | null) => {
    if (id === null || seen.has(id)) return;
    seen.add(id);
    const n = byId.get(id);
    if (!n) return;
    if (n.kind === "condition") {
      walk(n.yes);
      walk(n.no);
    } else walk(n.next);
  };
  walk(g.start);
  return { ...g, nodes: g.nodes.filter((n) => seen.has(n.id)) };
}

type NewNode = { kind: "action"; action: unknown } | { kind: "wait"; minutes: number } | { kind: "condition"; test: unknown };

// Puts a step into a slot. The step that was there follows it (a condition keeps it on its yes path).
export function insertNode(g: Graph, slot: Slot, spec: NewNode): { ok: true; graph: Graph } | { ok: false; message: string } {
  const out = copy(g);
  const id = newId();
  const old = getSlot(out, slot);
  const node = (spec.kind === "condition" ? { id, kind: "condition", test: spec.test, yes: old, no: null } : { id, ...spec, next: old }) as Node;
  out.nodes.push(node);
  setSlot(out, slot, id);
  return finish(out);
}

export function replaceNode(g: Graph, id: string, spec: NewNode): { ok: true; graph: Graph } | { ok: false; message: string } {
  const out = copy(g);
  const i = out.nodes.findIndex((n) => n.id === id);
  if (i < 0) return { ok: false, message: "Step not found." };
  const old = out.nodes[i];
  // A step may change kind; its onward links are kept where the shapes allow it.
  const next = old.kind === "condition" ? old.yes : old.next;
  out.nodes[i] = (spec.kind === "condition"
    ? { id, kind: "condition", test: spec.test, yes: next, no: old.kind === "condition" ? old.no : null }
    : { id, ...spec, next }) as Node;
  return finish(out);
}

export function removeNode(g: Graph, id: string): { ok: true; graph: Graph } | { ok: false; message: string } {
  const out = copy(g);
  const n = out.nodes.find((x) => x.id === id);
  if (!n) return { ok: false, message: "Step not found." };
  const after = n.kind === "condition" ? null : n.next;
  if (out.start === id) out.start = after;
  for (const x of out.nodes) {
    if (x.kind === "condition") {
      if (x.yes === id) x.yes = after;
      if (x.no === id) x.no = after;
    } else if (x.next === id) x.next = after;
  }
  out.nodes = out.nodes.filter((x) => x.id !== id);
  return finish(out);
}

function finish(g: Graph): { ok: true; graph: Graph } | { ok: false; message: string } {
  return parseGraph(prune(g));
}

const UNIT_MINUTES: Record<string, number> = { minutes: 1, hours: 60, days: 1440 };

// Builds a step from the editor's flat form fields; empty fields are dropped and the graph schema does the real validation.
export function specFromFields(f: Record<string, string>): NewNode | null {
  const clean = (keys: string[]) => Object.fromEntries(keys.filter((k) => (f[k] ?? "").trim() !== "").map((k) => [k, f[k].trim()]));
  if (f.kind === "wait") {
    const minutes = Number(f.amount) * (UNIT_MINUTES[f.unit] ?? 0);
    return Number.isFinite(minutes) && minutes > 0 ? { kind: "wait", minutes: Math.round(minutes) } : null;
  }
  if (f.kind === "action") return { kind: "action", action: { type: f.type, ...clean(["label_id", "field", "value", "campaign_id", "reason", "note", "message"]) } };
  if (f.kind === "condition") {
    const test: Record<string, unknown> = { type: f.type, ...clean(["field", "op", "value", "label_id", "question"]) };
    if (f.type === "random_split") test.percent = Number(f.percent);
    return { kind: "condition", test };
  }
  return null;
}
