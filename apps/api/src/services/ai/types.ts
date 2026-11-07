import type { AnalyzerResult } from "../analyzers/types.js";

export type AiStructuredReport = {
  phase: "D";
  /** Human-readable; always present so MOCK vs REAL is obvious in the UI. */
  providerMode: "MOCK" | "REAL";
  summary: string;
  /** Optional copy of structural analyzer output when available. */
  structural?: AnalyzerResult;
  /** Model or stub metadata. */
  modelLabel: string;
};

export type AiAnalyzeInput = {
  assetId: string;
  contributorUserId: string;
  assetType: string;
  mimeType: string;
  checksumSha256: string;
  sizeBytes: number;
  bytes: Buffer;
  structuralResult: AnalyzerResult;
};

export type AiProvider = {
  readonly id: string;
  analyze(input: AiAnalyzeInput): Promise<{
    verdict: "pass" | "warn" | "fail";
    score: number | null;
    report: AiStructuredReport;
    providerMeta: Record<string, unknown>;
  }>;
};
