import { describe, expect, test } from "vitest";
import { rights, twoFactorGate } from "@/lib/security/two-factor";

describe("twoFactorGate", () => {
  test("lets everyone in when the workspace does not require two-factor", () => {
    expect(twoFactorGate({ required: false, currentLevel: "aal1", nextLevel: "aal1" })).toBe("ok");
  });
  test("sends a member without a verified factor to enroll", () => {
    expect(twoFactorGate({ required: true, currentLevel: "aal1", nextLevel: "aal1" })).toBe("enroll");
    expect(twoFactorGate({ required: true, currentLevel: null, nextLevel: undefined })).toBe("enroll");
  });
  test("asks a member with a factor for a code until the session is aal2", () => {
    expect(twoFactorGate({ required: true, currentLevel: "aal1", nextLevel: "aal2" })).toBe("challenge");
    expect(twoFactorGate({ required: true, currentLevel: "aal2", nextLevel: "aal2" })).toBe("ok");
  });
});

describe("rights", () => {
  test("the role decides when no second step is required", () => {
    expect(rights("owner", false, "aal1")).toEqual({ canManage: true, canWrite: true });
    expect(rights("member", false, "aal1")).toEqual({ canManage: false, canWrite: true });
    expect(rights("viewer", false, "aal2")).toEqual({ canManage: false, canWrite: false });
  });
  test("a required second step that is missing takes every right away, whatever the role", () => {
    for (const role of ["owner", "admin", "member", "viewer"] as const)
      for (const level of ["aal1", null, undefined]) expect(rights(role, true, level)).toEqual({ canManage: false, canWrite: false });
    expect(rights("admin", true, "aal2")).toEqual({ canManage: true, canWrite: true });
  });
});
