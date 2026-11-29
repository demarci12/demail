// robots.txt parsing for the website reader. Longest matching rule wins and Allow wins a tie; no robots.txt means allowed.
export type RobotsRules = { allow: string[]; disallow: string[] };
const MAX_LINES = 2000;

export function parseRobots(text: string, agent: string): RobotsRules {
  const me = agent.toLowerCase();
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/).slice(0, MAX_LINES)) {
    const line = raw.replace(/#.*/, "").trim();
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (key === "user-agent") {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], allow: [], disallow: [] }));
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === "allow") cur.allow.push(value);
    else if (key === "disallow") cur.disallow.push(value);
  }
  const named = groups.filter((g) => g.agents.some((a) => a !== "*" && me.includes(a)));
  const chosen = named.length ? named : groups.filter((g) => g.agents.includes("*"));
  return { allow: chosen.flatMap((g) => g.allow), disallow: chosen.flatMap((g) => g.disallow).filter((d) => d !== "") };
}

function matchLength(rule: string, path: string): number {
  const anchored = rule.endsWith("$");
  const body = anchored ? rule.slice(0, -1) : rule;
  const re = new RegExp(`^${body.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}${anchored ? "$" : ""}`);
  return re.test(path) ? body.length : -1;
}

export function robotsAllows(rules: RobotsRules, path: string): boolean {
  const best = (list: string[]) => list.reduce((m, r) => Math.max(m, r ? matchLength(r, path) : -1), -1);
  const a = best(rules.allow);
  const d = best(rules.disallow);
  return d < 0 || a >= d;
}
