import { expect, test } from "vitest";
import { compareWorkers } from "../../scripts/scheduler-observation.mjs";

const stamp = (seconds: number) => new Date(seconds * 1000).toISOString();
function report(seconds: number) {
  return {
    project: "demo", candidate: "candidate", held: true,
    workers: ["send", "sync", "warmup"].map(job => ({
      job, held: true, healthy: true, runs: String(10 + seconds / 60),
      observed_at: stamp(seconds), last_run_at: stamp(seconds - 1),
    })),
  };
}

test.each([120, 600])("accepts a held sample at %i seconds with reordered rows", seconds => {
  const prior = report(0);
  prior.workers.reverse();
  const result = compareWorkers(prior, report(seconds));
  expect(result.held_at_both_samples).toBe(true);
  expect(result.advances.map(row => row.advanced)).toEqual([true, true, true]);
});

test.each([119, 601])("rejects a sample at %i seconds", seconds => {
  expect(() => compareWorkers(report(0), report(seconds))).toThrow(/minutes/);
});

test.each(["project", "candidate"] as const)("rejects a different %s", field => {
  expect(() => compareWorkers({ ...report(0), [field]: "other" }, report(120))).toThrow(/candidate/);
});

test("rejects duplicate workers and mixed snapshots", () => {
  const prior = report(0);
  prior.workers[1].observed_at = stamp(1);
  expect(() => compareWorkers(prior, report(120))).toThrow(/timestamps/);
  prior.workers[1] = prior.workers[0];
  expect(() => compareWorkers(prior, report(120))).toThrow(/one sample/);
});

test.each([{ runs: "" }, { runs: "10" }, { runs: "1.5" }, { healthy: false },
  { last_run_at: stamp(0) }, { last_run_at: stamp(121) }])("flags an invalid advance %j", patch => {
  const current = report(120);
  Object.assign(current.workers[0], patch);
  expect(compareWorkers(report(0), current).advances[0].advanced).toBe(false);
});

test("flags a released hold in either query", () => {
  const prior = report(0);
  prior.held = false;
  expect(compareWorkers(prior, report(120)).held_at_both_samples).toBe(false);
  const current = report(120);
  current.workers[1].held = false;
  expect(compareWorkers(report(0), current).held_at_both_samples).toBe(false);
});
