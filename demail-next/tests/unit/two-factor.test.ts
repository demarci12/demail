import { describe, expect, test } from "vitest";
import { twoFactorGate } from "@/lib/security/two-factor";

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
