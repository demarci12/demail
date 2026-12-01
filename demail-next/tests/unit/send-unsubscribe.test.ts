import { afterEach, expect, test, vi } from "vitest";
import { runSendTick } from "@/lib/send/run";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

test.each([undefined, "", "mailto:owner@example.test", "https://example.test/?p=1"])(
  "stops before claiming campaign enrollments when the production link base is %j",
  async (base) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", base);
    await expect(runSendTick()).rejects.toThrow("Campaign sending requires a valid NEXT_PUBLIC_APP_URL for unsubscribe links");
    expect(createAdminClient).not.toHaveBeenCalled();
  },
);

test("stops before claiming campaign enrollments when the unsubscribe format is invalid", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.test");
  vi.stubEnv("UNSUBSCRIBE_TOKEN_FORMAT", "invalid-mode");
  await expect(runSendTick()).rejects.toThrow("UNSUBSCRIBE_TOKEN_FORMAT must be legacy, v2 or ticket");
  expect(createAdminClient).not.toHaveBeenCalled();
});

test.each([undefined, ""])("uses the local default in development when the link base is %j", async (base) => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", base);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "example");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "example");
  vi.stubEnv("RESEND_API_KEY", "example");
  vi.stubEnv("CRON_SECRET", "c".repeat(16));
  vi.stubEnv("UNSUBSCRIBE_SECRET", "s".repeat(32));
  vi.mocked(createAdminClient).mockImplementation(() => { throw new Error("Reached claim setup"); });
  await expect(runSendTick()).rejects.toThrow("Reached claim setup");
});
