// Exercise a disposable CI build. Never point these requests at a remote deployment.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const revision = process.argv[2];
assert.match(revision ?? "", /^[0-9a-f]{40}$/);
assert(!readdirSync(".").some(file => /^\.env($|\.)/.test(file) && file !== ".env.example"),
  "Use a clean checkout with no local environment files");
const host = "127.0.0.1";
const port = "3197";
const origin = "http://" + host + ":" + port;
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", host, "-p", port], {
  stdio: ["ignore", "inherit", "inherit"],
  env: {
    PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid", NEXT_PUBLIC_SUPABASE_ANON_KEY: "ci-placeholder",
    NEXT_PUBLIC_APP_URL: "https://example.invalid", DEMAIL_RELEASE_SHA: revision,
    CRON_SECRET: "ci-placeholder-secret",
  },
});
const closed = once(server, "close");
const get = (path, options = {}) => fetch(origin + path, { ...options, redirect: "manual", signal: AbortSignal.timeout(5000) });
try {
  let response;
  for (let i = 0; i < 80; i++) {
    assert.equal(server.exitCode, null, "Next.js exited before startup");
    try {
      response = await get("/api/v1/openapi.json");
      break;
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
      await delay(250);
    }
  }
  assert.equal(response?.status, 200);
  assert.equal(response.headers.get("x-demail-revision"), revision);
  const { paths } = await response.json();
  assert.ok((paths["/campaigns"] ?? paths["/api/v1/campaigns"])?.post);
  const page = await get("/app/campaigns");
  assert.equal(page.status, 307);
  const location = new URL(page.headers.get("location"), origin);
  assert.equal(location.pathname, "/login");
  assert.equal(location.searchParams.get("next"), "/app/campaigns");
  const jobs = readdirSync("src/app/api/cron", { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name);
  for (const name of ["send", "sync", "warmup", "tick"]) assert.ok(jobs.includes(name), name);
  for (const job of jobs) {
    for (const method of ["GET", "POST"]) {
      assert.equal((await get("/api/cron/" + job, { method })).status, 401, method + " " + job);
    }
  }
  assert.equal((await get("/api/v1/campaigns")).status, 401);
  const post = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
  assert.equal((await get("/api/v1/campaigns", post)).status, 401);
  assert.equal((await get("/api/mcp", post)).status, 401);
  console.log(`Passed revision, contract, login redirect, REST, MCP and GET/POST authorization for ${jobs.length} workers.`);
} finally {
  server.kill();
  const timer = setTimeout(() => server.kill("SIGKILL"), 5000);
  await closed;
  clearTimeout(timer);
}
