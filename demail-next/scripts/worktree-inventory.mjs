// Report only. Squash merges and cherry-picks can leave useful commits outside main.
import { execFileSync } from "node:child_process";
const git = (...args) => execFileSync("git", ["--no-optional-locks", ...args], { encoding: "utf8" });
const base = git("rev-parse", "--verify", "refs/heads/main^{commit}").trim();
const rows = git("worktree", "list", "--porcelain", "-z").split("\0\0").filter(Boolean).map(block => {
  const fields = block.split("\0");
  const field = key => fields.find(item => item.startsWith(key + " "))?.slice(key.length + 1);
  const path = field("worktree");
  const commit = field("HEAD");
  const record = { path, commit, branch: field("branch"), locked: fields.some(f => /^locked( |$)/.test(f)) };
  if (!commit || fields.some(f => /^prunable( |$)/.test(f))) return { ...record, state: "inspect" };
  try {
    const ahead = Number(git("rev-list", "--count", base + ".." + commit));
    const dirty = Boolean(git("-C", path, "status", "--porcelain", "--untracked-files=normal"));
    return { ...record, ahead, dirty, state: dirty ? "dirty" : ahead ? "outside_main" : "in_main" };
  } catch {
    return { ...record, state: "inspect" };
  }
});
const counts = {};
for (const { state } of rows) counts[state] = (counts[state] ?? 0) + 1;
console.log(JSON.stringify({ base, counts, rows }, null, 2));
