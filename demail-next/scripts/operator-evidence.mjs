import { spawnSync } from "node:child_process";
import { z } from "zod";

// Supabase CLI 3.4 identifies the database on stderr for SQL queries.
// Never infer a target from the requested arguments or database rows.
function matches(project, result, stderr, sql) {
  const targets = stderr.split(/\r?\n/).filter(line => line.startsWith("Target:"));
  if (targets.length > 1) return false;
  const ref = targets[0]?.match(/^Target: project .+ \(([a-z]{20})\)(?: · [^\r\n]+)?$/u)?.[1];
  if (targets.length && ref !== project) return false;
  if (Object.hasOwn(result, "target")) return result.target?.project_ref === project;
  return sql && ref === project;
}

// CLI exceptions can contain the full command, query results and private identifiers.
export function operatorEvidence(project, args, read, timeout = 30000) {
  const sql = args[0] === "db" && args[1] === "query" && args.includes("--read-only");
  if (!/^[a-z]{20}$/.test(project) || !(sql || (args[0] === "backups" && args[1] === "list"))) {
    throw Error("Expected a project reference and a read-only evidence command.");
  }
  try {
    const run = spawnSync("supabase", [...args, "--remote=" + project], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout,
    });
    if (run.status === 0 && !run.error) {
      const result = JSON.parse(run.stdout);
      if (matches(project, result, run.stderr, sql)) return read(result);
    }
  } catch { /* Do not include private evidence in failure output. */ }
  throw Error("Operator evidence unavailable. Check CLI login, target project and complete query results.");
}

export const metric = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.int().nonnegative());
