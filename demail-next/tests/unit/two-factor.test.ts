import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
    expect(rights("owner", false, "aal1")).toMatchObject({ canManage: true, canWrite: true });
    expect(rights("member", false, "aal1")).toMatchObject({ canManage: false, canWrite: true });
    expect(rights("viewer", false, "aal2")).toMatchObject({ canManage: false, canWrite: false });
  });
  test("a required second step that is missing takes every right away, whatever the role", () => {
    for (const role of ["owner", "admin", "member", "viewer"] as const)
      for (const level of ["aal1", null, undefined]) expect(rights(role, true, level)).toEqual({ confirmed: false, canManage: false, canWrite: false });
    expect(rights("admin", true, "aal2")).toMatchObject({ canManage: true, canWrite: true });
  });
});

// The blocking page covers pages, not route handlers: each one that opens a workspace has to look at the session's rights.
test("every download and connect address in the app checks the second step", () => {
  const dir = join(process.cwd(), "src/app/app");
  const routes = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith("route.ts"));
  expect(routes.length).toBeGreaterThan(4);
  const open = routes.filter((f) => {
    const code = readFileSync(join(dir, f), "utf8");
    return code.includes("getOrgContext()") && !/if \(!(confirmed|canManage|canWrite)\)/.test(code);
  });
  expect(open).toEqual([]);
});

// Some writes run with the service role or change no rows without an error, so the database alone does not tell a view-only member no.
test("every workspace action checks the role, except those about your own account", () => {
  const own = ["openClient", "openNotification", "markAllRead", "clearRead", "saveNotificationSettings", "saveName", "changeEmail", "changePassword", "leaveWorkspace", "researchContact"];
  const dir = join(process.cwd(), "src/app/app");
  const open: string[] = [];
  let checked = 0;
  for (const file of readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith("actions.ts"))) {
    const code = new Map<string, string>();
    for (const part of readFileSync(join(dir, file), "utf8").split(/^(?=(?:export )?(?:async )?function )/m)) {
      const name = /^(?:export )?(?:async )?function (\w+)/.exec(part)?.[1];
      if (name) code.set(name, part);
    }
    const guarded = (name: string, seen: string[] = []): boolean =>
      /\b(canWrite|canManage)\b/.test(code.get(name)!) ||
      [...code.keys()].some((other) => other !== name && !seen.includes(other) && new RegExp(`\\b${other}\\(`).test(code.get(name)!) && guarded(other, [...seen, name]));
    for (const [name, part] of code) {
      if (!part.startsWith("export")) continue;
      checked++;
      if (!own.includes(name) && !guarded(name)) open.push(`${file} ${name}`);
    }
  }
  expect(checked).toBeGreaterThan(80);
  expect(open).toEqual([]);
});
