// Decides what a signed-in member must do before using the workspace, from the workspace setting and the session assurance level.
export type TwoFactorGate = "ok" | "enroll" | "challenge";

export function twoFactorGate(input: { required: boolean; currentLevel: string | null | undefined; nextLevel: string | null | undefined }): TwoFactorGate {
  if (!input.required || input.currentLevel === "aal2") return "ok";
  // nextLevel is aal2 only when the user already has a verified factor.
  return input.nextLevel === "aal2" ? "challenge" : "enroll";
}
