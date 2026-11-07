export type AssetType = "video" | "image" | "audio" | "document" | "archive";

export type AnalyzerFinding = {
  code: string;
  severity: "info" | "warn" | "fail";
  message: string;
};

export type AnalyzerInput = {
  bytes: Buffer;
  /** Client-declared MIME type. */
  mimeType: string;
  filename?: string | null;
};

export type AnalyzerResult = {
  analyzer: string;
  analyzerVersion: string;
  assetType: AssetType;
  declaredMimeType: string;
  detectedMimeType: string | null;
  container: string | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  byteSize: number;
  verdict: "pass" | "warn" | "fail";
  findings: AnalyzerFinding[];
};

/**
 * Per-type analyzer contract. Phase B ships deterministic structural
 * analyzers; Phase D can add AI-backed implementations behind the same
 * interface without changing upload or storage code.
 */
export interface AssetAnalyzer {
  readonly assetType: AssetType;
  readonly name: string;
  readonly version: string;
  supports(input: AnalyzerInput): boolean;
  analyze(input: AnalyzerInput): Promise<AnalyzerResult>;
}

export class UnsupportedAssetTypeError extends Error {
  constructor(assetType: string) {
    super(`No analyzer is registered for asset type "${assetType}"`);
    this.name = "UnsupportedAssetTypeError";
  }
}

export function baseResult(
  analyzer: AssetAnalyzer,
  input: AnalyzerInput,
  patch: Partial<AnalyzerResult> & Pick<AnalyzerResult, "findings">,
): AnalyzerResult {
  const hasFail = patch.findings.some((finding) => finding.severity === "fail");
  const hasWarn = patch.findings.some((finding) => finding.severity === "warn");

  return {
    analyzer: analyzer.name,
    analyzerVersion: analyzer.version,
    assetType: analyzer.assetType,
    declaredMimeType: input.mimeType,
    detectedMimeType: null,
    container: null,
    width: null,
    height: null,
    durationSeconds: null,
    byteSize: input.bytes.byteLength,
    verdict: hasFail ? "fail" : hasWarn ? "warn" : "pass",
    ...patch,
  };
}
