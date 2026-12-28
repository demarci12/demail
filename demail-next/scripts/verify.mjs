// One report per checkout. A worker can report success only for a clean, stable revision.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const snapshot = () => ({
  commit: git("rev-parse", "HEAD"),
  dirty: Boolean(git("status", "--porcelain", "--untracked-files=normal", "--", ".", "../.github/workflows/demail-next.yml")),
});
const start = snapshot();
const folder = ".verification";
mkdirSync(folder, { recursive: true });
function report(status, checks = []) {
  const temp = folder + "/" + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify({ ...start, status, checks, timestamp: new Date().toISOString() }, null, 2) + "\n");
  renameSync(temp, folder + "/result.json");
}
function check(name, executable, args) {
  return new Promise(resolve => {
    const then = performance.now();
    const child = spawn(executable, args, { stdio: ["ignore", "inherit", "inherit"] });
    child.on("error", err => console.error(name, err.message));
    child.on("close", (code, signal) => resolve({
      name, code, signal, durationMs: Math.round(performance.now() - then),
    }));
  });
}
report("running");
const checks = await Promise.all([
  check("types", "tsc", ["--noEmit"]),
  check("lint", "eslint", [".", "--max-warnings=0"]),
  check("tests", "vitest", ["run", "--coverage"]),
]);
const end = snapshot();
const failed = checks.some(result => result.code !== 0) || start.commit !== end.commit;
const status = failed ? "failed" : start.dirty || end.dirty ? "draft" : "verified";
report(status, checks);
console.table(checks);
console.log(status, start.commit, folder + "/result.json");
if (failed || (status === "draft" && process.argv.includes("--clean"))) process.exitCode = 1;
