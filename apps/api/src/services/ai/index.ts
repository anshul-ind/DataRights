import type { ApiEnv } from "@datarights/shared";

import { createMockAiProvider } from "./mock-provider.js";
import { createRealAiProvider } from "./real-provider.js";
import type { AiProvider } from "./types.js";

export type { AiAnalyzeInput, AiProvider, AiStructuredReport } from "./types.js";

export function createAiProvider(config: ApiEnv): AiProvider {
  if (config.AI_PROVIDER === "real") {
    return createRealAiProvider(config);
  }
  return createMockAiProvider();
}
