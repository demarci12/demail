import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { assertProductionSchema } from "./scripts/production-schema";

export default async function nextConfig(phase: string): Promise<NextConfig> {
  if (phase === PHASE_PRODUCTION_BUILD && process.env.VERCEL_ENV === "production") {
    await assertProductionSchema();
  }
  return {
    // Server action arguments can hold mailbox passwords, so development logging of them stays off.
    logging: { serverFunctions: false },
  };
}
