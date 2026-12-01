import { z } from "zod";
import { validateDisplayName } from "./input";

export const contactPersonName = z.string().nullish().transform((value, ctx) => {
  if (value == null) return value;
  const name = validateDisplayName(value, "person", true);
  if (name !== null) return name;
  ctx.addIssue({ code: "custom", message: "Use a plain-text name of up to 50 characters." });
  return z.NEVER;
});
