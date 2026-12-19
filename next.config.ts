import path from "path";
import { fileURLToPath } from "url";

import type { NextConfig } from "next";

import { securityHeaders } from "./src/lib/security-headers";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Prefer this app as tracing root when multiple lockfiles exist on the machine.
  outputFileTracingRoot: projectRoot,
  /** Keep native / Node-only deps out of the client bundle if ever imported from src. */
  serverExternalPackages: ["pg", "drizzle-orm", "@datarights/database"],
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders() }];
  },
};

export default nextConfig;
