import { execFileSync } from "node:child_process";
import { z } from "zod";

// CLI exceptions can contain the full command, query results and private identifiers.
export function operatorEvidence(project, args, read, timeout = 30000) {
  try {
    const result = JSON.parse(execFileSync("supabase", [...args, "--remote=" + project], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout,
    }));
    if (result.target?.project_ref === project) return read(result);
  } catch { /* Do not include private evidence in failure output. */ }
  throw Error("Operator evidence unavailable. Check CLI login, target project and complete query results.");
}

export const metric = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.int().nonnegative());
