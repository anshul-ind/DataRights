import type { AiAnalyzeInput, AiProvider } from "./types.js";

/**
 * Deterministic MOCK AI: wraps structural Phase B analyzers with a labeled JSON report.
 * Never calls external networks.
 */
export function createMockAiProvider(): AiProvider {
  return {
    id: "mock",
    async analyze(input: AiAnalyzeInput) {
      const structural = input.structuralResult;
      const verdict = structural.verdict;
      const score =
        verdict === "pass" ? 85 : verdict === "warn" ? 60 : 30;

      return {
        verdict,
        score,
        report: {
          phase: "D",
          providerMode: "MOCK",
          summary:
            verdict === "pass"
              ? "MOCK: Structural checks passed; queued for human review."
              : verdict === "warn"
                ? "MOCK: Structural warnings present; human review recommended."
                : "MOCK: Structural failure detected; review required.",
          structural,
          modelLabel: "mock-deterministic-v1",
        },
        providerMeta: {
          mode: "MOCK",
          analyzer: structural.analyzer,
          analyzerVersion: structural.analyzerVersion,
        },
      };
    },
  };
}
