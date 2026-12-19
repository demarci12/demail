import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Server action arguments can hold mailbox passwords, so development logging of them stays off.
  logging: { serverFunctions: false },
};

export default nextConfig;
