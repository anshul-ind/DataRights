import type {
  AnalyzerInput,
  AnalyzerResult,
  AssetAnalyzer,
} from "./types.js";
import { baseResult } from "./types.js";

type ImageInfo = {
  mimeType: string;
  container: string;
  width: number | null;
  height: number | null;
};

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export class ImageAnalyzer implements AssetAnalyzer {
  readonly assetType = "image" as const;
  readonly name = "structural-image";
  readonly version = "1.0.0";

  supports(input: AnalyzerInput): boolean {
    return input.mimeType.toLowerCase().startsWith("image/");
  }

  async analyze(input: AnalyzerInput): Promise<AnalyzerResult> {
    const info = detectImage(input.bytes);
    if (!info) {
      return baseResult(this, input, {
        findings: [
          {
            code: "image_unrecognized",
            severity: "fail",
            message: "Bytes do not match a supported image container",
          },
        ],
      });
    }

    const findings = [];
    if (normalizeMime(input.mimeType) !== info.mimeType) {
      findings.push({
        code: "mime_mismatch",
        severity: "warn" as const,
        message: `Declared ${input.mimeType} but detected ${info.mimeType}`,
      });
    }
    if (info.width === null || info.height === null) {
      findings.push({
        code: "dimensions_unavailable",
        severity: "warn" as const,
        message: "Image container was detected but dimensions could not be read",
      });
    }

    return baseResult(this, input, {
      detectedMimeType: info.mimeType,
      container: info.container,
      width: info.width,
      height: info.height,
      findings,
    });
  }
}

export function detectImage(bytes: Buffer): ImageInfo | null {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return {
      mimeType: "image/png",
      container: "png",
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
    };
  }

  const ascii = bytes.subarray(0, 12).toString("ascii");
  if (ascii.startsWith("GIF87a") || ascii.startsWith("GIF89a")) {
    if (bytes.length < 10) {
      return { mimeType: "image/gif", container: "gif", width: null, height: null };
    }
    return {
      mimeType: "image/gif",
      container: "gif",
      width: bytes.readUInt16LE(6),
      height: bytes.readUInt16LE(8),
    };
  }

  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const size = jpegSize(bytes);
    return {
      mimeType: "image/jpeg",
      container: "jpeg",
      width: size?.width ?? null,
      height: size?.height ?? null,
    };
  }

  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") {
    return detectWebp(bytes);
  }

  if (ascii.startsWith("BM") && bytes.length >= 26) {
    return {
      mimeType: "image/bmp",
      container: "bmp",
      width: Math.abs(bytes.readInt32LE(18)),
      height: Math.abs(bytes.readInt32LE(22)),
    };
  }

  return null;
}

function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  const sof = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
    0xcf,
  ]);

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) {
      offset += 2;
      continue;
    }
    if (marker >= 0xd0 && marker <= 0xd7) {
      offset += 2;
      continue;
    }

    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2) {
      return null;
    }
    if (sof.has(marker)) {
      return {
        height: bytes.readUInt16BE(offset + 5),
        width: bytes.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + length;
  }
  return null;
}

function detectWebp(bytes: Buffer): ImageInfo {
  const chunk = bytes.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X" && bytes.length >= 30) {
    return {
      mimeType: "image/webp",
      container: "webp",
      width: readUInt24LE(bytes, 24) + 1,
      height: readUInt24LE(bytes, 27) + 1,
    };
  }
  if (chunk === "VP8 " && bytes.length >= 30) {
    const data = 20;
    if (bytes[data + 3] === 0x9d && bytes[data + 4] === 0x01 && bytes[data + 5] === 0x2a) {
      return {
        mimeType: "image/webp",
        container: "webp",
        width: bytes.readUInt16LE(data + 6) & 0x3fff,
        height: bytes.readUInt16LE(data + 8) & 0x3fff,
      };
    }
  }
  if (chunk === "VP8L" && bytes.length >= 25) {
    const bits = bytes.readUInt32LE(21);
    return {
      mimeType: "image/webp",
      container: "webp",
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }

  return { mimeType: "image/webp", container: "webp", width: null, height: null };
}

function readUInt24LE(bytes: Buffer, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function normalizeMime(value: string): string {
  const lower = value.toLowerCase();
  return lower === "image/jpg" ? "image/jpeg" : lower;
}
