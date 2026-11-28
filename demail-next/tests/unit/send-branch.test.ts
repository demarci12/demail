import { describe, expect, test } from "vitest";
import { branchTarget, graphProblems, type GraphStep } from "@/lib/send/branch";

const step = (id: string, position: number, over: Partial<GraphStep> = {}): GraphStep => ({
  id, position, type: "email", branch_condition: null, yes_action: null, yes_step_id: null, no_action: null, no_step_id: null, ...over,
});
const branch = (id: string, position: number, over: Partial<GraphStep> = {}) =>
  step(id, position, { type: "branch", branch_condition: "opened", yes_action: "next", no_action: "end", ...over });

describe("branchTarget", () => {
  const steps = [step("a", 1), branch("b", 2, { yes_action: "step", yes_step_id: "d", no_action: "next" }), step("c", 3), step("d", 5)];
  const b = steps[1];
  test("next picks the closest later position, even with gaps", () => expect(branchTarget(steps, b, false)?.id).toBe("c"));
  test("step goes to the named step", () => expect(branchTarget(steps, b, true)?.id).toBe("d"));
  test("end gives null", () => expect(branchTarget(steps, branch("x", 1), false)).toBeNull());
  test("next after the last step gives null", () => expect(branchTarget(steps, step("d", 5, { type: "branch", yes_action: "next" }), true)).toBeNull());
  test("a step target that is not later or does not exist gives null", () => {
    expect(branchTarget(steps, branch("b", 2, { yes_action: "step", yes_step_id: "a" }), true)).toBeNull();
    expect(branchTarget(steps, branch("b", 2, { yes_action: "step", yes_step_id: "zzz" }), true)).toBeNull();
    expect(branchTarget(steps, branch("b", 2, { yes_action: "step", yes_step_id: "b" }), true)).toBeNull();
  });
  test("an unset action ends the path", () => expect(branchTarget(steps, step("c", 3), true)).toBeNull());
});

describe("graphProblems", () => {
  test("a plain sequence and a valid branch have none", () => {
    expect(graphProblems([step("a", 1), branch("b", 2), step("c", 3)])).toEqual([]);
  });
  test("a branch with an unknown condition", () => {
    expect(graphProblems([branch("b", 1, { branch_condition: "bounced" })])).toEqual(["Step 1 has no valid condition."]);
  });
  test("a branch with a missing action", () => {
    expect(graphProblems([branch("b", 1, { yes_action: null })])).toEqual(["Step 1 has no valid target."]);
  });
  test("a jump to a missing step, or one that is not after it", () => {
    const steps = [step("a", 1), branch("b", 2, { yes_action: "step", yes_step_id: "gone", no_action: "step", no_step_id: "a" })];
    expect(graphProblems(steps)).toEqual(["Step 2 goes to a step that no longer exists.", "Step 2 goes to a step that is not after it."]);
  });
  test("step numbers follow position, not the order of the array", () => {
    expect(graphProblems([branch("b", 2, { branch_condition: "x" }), step("a", 1)])).toEqual(["Step 2 has no valid condition."]);
  });
  test("does not change the input order", () => {
    const steps = [step("b", 2), step("a", 1)];
    graphProblems(steps);
    expect(steps.map((s) => s.id)).toEqual(["b", "a"]);
  });
});
