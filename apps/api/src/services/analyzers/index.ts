import { ImageAnalyzer } from "./image.js";
import type { AnalyzerInput, AnalyzerResult, AssetAnalyzer } from "./types.js";
import { UnsupportedAssetTypeError } from "./types.js";
import { VideoAnalyzer } from "./video.js";

export type AnalyzerRegistry = {
  get(assetType: string): AssetAnalyzer;
  analyze(assetType: string, input: AnalyzerInput): Promise<AnalyzerResult>;
  registeredTypes(): string[];
};

export function createAnalyzerRegistry(): AnalyzerRegistry {
  const analyzers = new Map<string, AssetAnalyzer>();

  for (const analyzer of [new VideoAnalyzer(), new ImageAnalyzer()]) {
    if (analyzers.has(analyzer.assetType)) {
      throw new Error(`Duplicate analyzer for ${analyzer.assetType}`);
    }
    analyzers.set(analyzer.assetType, analyzer);
  }

  return {
    get(assetType) {
      const analyzer = analyzers.get(assetType);
      if (!analyzer) {
        throw new UnsupportedAssetTypeError(assetType);
      }
      return analyzer;
    },
    analyze(assetType, input) {
      return this.get(assetType).analyze(input);
    },
    registeredTypes() {
      return [...analyzers.keys()];
    },
  };
}

export type { AnalyzerInput, AnalyzerResult, AssetAnalyzer } from "./types.js";
export { UnsupportedAssetTypeError } from "./types.js";
