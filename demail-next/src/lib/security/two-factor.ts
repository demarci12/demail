// Decides what a signed-in member must do before using the workspace, from the workspace setting and the session assurance level.
export type TwoFactorGate = "ok" | "enroll" | "challenge";

export function twoFactorGate(input: { required: boolean; currentLevel: string | null | undefined; nextLevel: string | null | undefined }): TwoFactorGate {
  if (!input.required || input.currentLevel === "aal2") return "ok";
  // nextLevel is aal2 only when the user already has a verified factor.
  return input.nextLevel === "aal2" ? "challenge" : "enroll";
}

// What a member may do in this session: the role decides, and a workspace that requires two-step sign-in also needs a completed second step.
export function rights(role: "owner" | "admin" | "member" | "viewer", required: boolean, level: string | null | undefined) {
  const confirmed = !required || level === "aal2";
  return { confirmed, canManage: confirmed && (role === "owner" || role === "admin"), canWrite: confirmed && role !== "viewer" };
}
