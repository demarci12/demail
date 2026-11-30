import { afterEach, expect, test, vi } from "vitest";
import { runSendTick } from "@/lib/send/run";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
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
