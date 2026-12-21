import { describe, expect, test } from "vitest";
import { enrollmentProgress } from "@/lib/enrollment-progress";

const steps = [{ position: 0, type: "email" }, { position: 1, type: "wait" }, { position: 2, type: "email" }];
const at = "2026-12-22T09:00:00Z";
const row = (o: object) => ({ status: "active", current_step: 0, next_send_at: at, stopped_reason: null, ...o });

describe("enrollmentProgress", () => {
  test("counts only emails, so a wait step is not one of them", () => {
    expect(enrollmentProgress(row({}), "active", steps)).toEqual({ kind: "next", email: 1, emails: 2, at, held: null });
    expect(enrollmentProgress(row({ current_step: 1 }), "active", steps)).toMatchObject({ email: 2 });
    expect(enrollmentProgress(row({ current_step: 2 }), "active", steps)).toMatchObject({ email: 2 });
  });
  test("a held campaign gives no time, since nothing goes out", () => {
    expect(enrollmentProgress(row({}), "paused", steps)).toMatchObject({ held: "paused", at: null });
    expect(enrollmentProgress(row({}), "draft", steps)).toMatchObject({ held: "draft", at: null });
  });
  test("finished, stopped and failed", () => {
    expect(enrollmentProgress(row({ current_step: 3 }), "active", steps)).toEqual({ kind: "done", emails: 2 });
    expect(enrollmentProgress(row({ status: "completed" }), "active", steps)).toEqual({ kind: "done", emails: 2 });
    expect(enrollmentProgress(row({ status: "stopped", stopped_reason: "replied" }), "active", steps)).toEqual({ kind: "stopped", reason: "replied" });
    expect(enrollmentProgress(row({ status: "stopped", stopped_reason: "unsubscribed" }), "active", steps)).toEqual({ kind: "stopped", reason: null });
    expect(enrollmentProgress(row({ status: "failed" }), "active", steps)).toEqual({ kind: "failed" });
  });
});

describe("stop reasons", () => {
  test("names a manual stop and a spam complaint", () => {
    const steps = [{ position: 0, type: "email" }];
    const stopped = (stopped_reason: string) => enrollmentProgress({ status: "stopped", current_step: 0, next_send_at: null, stopped_reason }, "active", steps);
    expect(stopped("manual")).toEqual({ kind: "stopped", reason: "manual" });
    expect(stopped("complained")).toEqual({ kind: "stopped", reason: "complained" });
  });
});
