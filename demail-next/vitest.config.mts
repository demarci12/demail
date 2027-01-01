import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));
const stub = fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url));

const complete = { lines: 100, statements: 100, functions: 100, branches: 100 };

export default defineConfig({
  resolve: { alias: [{ find: /^@\//, replacement: `${src}/` }, { find: "server-only", replacement: stub }] },
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      thresholds: {
        lines: 75, statements: 72, functions: 67, branches: 61,
        "src/app/app/agency/actions.ts": complete,
        "src/app/app/settings/{slack,enrichment,branding,move}/actions.ts": complete,
        "src/lib/slack/{run,message,events}.ts": complete,
        "src/lib/mail/imap/client.ts": complete,
        "src/app/app/mailboxes/import/actions.ts": complete,
        "src/lib/migrate/providers/*.ts": { lines: 100, statements: 100, functions: 100, branches: 84 },
        "src/lib/{forms,enrichment}/run.ts": complete,
        "src/lib/booking.ts": complete,
        "src/lib/warmup/placement.ts": complete,
        "src/app/app/settings/crm/booking-actions.ts": complete,
        "src/app/app/deals/meetings/actions.ts": complete,
        "src/app/app/unibox/actions.ts": complete,
        "src/app/app/{automations,segments}/actions.ts": { lines: 100, statements: 90, functions: 100, branches: 80 },
        "src/app/app/mailboxes/actions.ts": { lines: 95, functions: 95, statements: 80, branches: 70 },
        "src/app/app/contacts/import/checkpoint.ts": complete,
        "src/lib/{contact-import-plan,import-rows,contact-origin,csv,xlsx}.ts": complete,
        "src/app/app/contacts/{bulk-actions,filtered-label-action}.ts": complete,
        "src/lib/segments/filtered-label.ts": complete,
        "src/lib/segments/{download,read-download}.ts": complete,
        "src/app/app/contacts/export/route.ts": complete,
        "src/lib/verify/**/*.ts": complete,
        "src/lib/crm/**/*.ts": complete,
        "src/lib/migrate/run.ts": complete,
        "src/app/app/campaigns/actions.ts": { lines: 100, functions: 100, statements: 87, branches: 76 },
        "src/lib/automations/engine.ts": { lines: 100, functions: 100, statements: 98, branches: 85 },
        "src/lib/leads/run.ts": { lines: 100, functions: 90, statements: 95, branches: 80 },
        "src/app/app/{deals,forms,leads}/actions.ts": { lines: 100, functions: 95, statements: 83, branches: 70 },
        "src/app/app/settings/crm/actions.ts": complete,
        "src/lib/warmup/run.ts": { lines: 100, statements: 100, functions: 100, branches: 80 },
        "src/lib/api/**/*.ts": complete,
        "src/app/api/**/*.ts": complete,
        "src/lib/{campaign-*,guided-audience,cron-*,poller-auth}.ts": complete,
        "src/lib/send/run.ts": { lines: 100, functions: 100, statements: 99, branches: 93 },
        "src/lib/send/{dispatch,provider-policy}.ts": complete,
        "src/app/app/mailboxes/campaign-senders.tsx": complete,
      },
      include: ["src/**/*.{ts,tsx}", "scripts/**/*.{ts,mjs}"],
      reportsDirectory: ".verification/coverage",
      reporter: ["text-summary", "json-summary", "json", "html"],
    },
  },
});
