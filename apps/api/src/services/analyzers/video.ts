import type {
  AnalyzerInput,
  AnalyzerResult,
  AssetAnalyzer,
} from "./types.js";
import { baseResult } from "./types.js";

type VideoInfo = {
  mimeType: string;
  container: string;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
};

const EBML_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

export class VideoAnalyzer implements AssetAnalyzer {
  readonly assetType = "video" as const;
  readonly name = "structural-video";
  readonly version = "1.0.0";

  supports(input: AnalyzerInput): boolean {
    return input.mimeType.toLowerCase().startsWith("video/");
  }

  async analyze(input: AnalyzerInput): Promise<AnalyzerResult> {
    const info = detectVideo(input.bytes);
    if (!info) {
      return baseResult(this, input, {
        findings: [
          {
            code: "video_unrecognized",
            severity: "fail",
            message: "Bytes do not match a supported video container",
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
    if (info.durationSeconds === null) {
      findings.push({
        code: "duration_unavailable",
        severity: "warn" as const,
        message: "Container detected but duration could not be read",
      });
    }

    return baseResult(this, input, {
      detectedMimeType: info.mimeType,
      container: info.container,
      width: info.width,
      height: info.height,
      durationSeconds: info.durationSeconds,
      findings,
    });
  }
}

export function detectVideo(bytes: Buffer): VideoInfo | null {
  if (bytes.length >= 12) {
    const boxType = bytes.subarray(4, 8).toString("ascii");
    if (boxType === "ftyp") {
      const brand = bytes.subarray(8, 12).toString("ascii");
      const isQuickTime = brand === "qt  ";
      const meta = readMp4Meta(bytes);
      return {
        mimeType: isQuickTime ? "video/quicktime" : "video/mp4",
        container: isQuickTime ? "mov" : "mp4",
        width: meta.width,
        height: meta.height,
        durationSeconds: meta.durationSeconds,
      };
    }
  }

  if (
    bytes.length >= 4 &&
    bytes.subarray(0, 4).equals(EBML_MAGIC)
  ) {
    const header = bytes.subarray(0, 64).toString("latin1");
    if (header.includes("webm")) {
      return {
        mimeType: "video/webm",
        container: "webm",
        width: null,
        height: null,
        durationSeconds: null,
      };
    }
    if (header.includes("matroska")) {
      return {
        mimeType: "video/x-matroska",
        container: "matroska",
        width: null,
        height: null,
        durationSeconds: null,
      };
    }
    return {
      mimeType: "video/webm",
      container: "ebml",
      width: null,
      height: null,
      durationSeconds: null,
    };
  }

  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "AVI "
  ) {
    return {
      mimeType: "video/x-msvideo",
      container: "avi",
      width: null,
      height: null,
      durationSeconds: null,
    };
  }

  if (bytes.subarray(0, 4).toString("ascii") === "OggS") {
    const header = bytes.subarray(0, 256).toString("latin1");
    if (header.includes("theora")) {
      return {
        mimeType: "video/ogg",
        container: "ogg",
        width: null,
        height: null,
        durationSeconds: null,
      };
    }
  }

  return null;
}

type Mp4Meta = {
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
};

/**
 * Minimal ISO-BMFF walk: read mvhd (duration) and the first tkhd (dimensions).
 * Unknown or malformed boxes stop traversal instead of throwing.
 */
export function readMp4Meta(bytes: Buffer): Mp4Meta {
  const meta: Mp4Meta = { width: null, height: null, durationSeconds: null };

  for (const box of boxes(bytes, 0, bytes.length)) {
    if (box.type !== "moov") {
      continue;
    }
    for (const child of boxes(bytes, box.payload, box.end)) {
      if (child.type === "mvhd") {
        meta.durationSeconds = readMvhdDuration(bytes, child.payload, child.end);
      } else if (child.type === "trak") {
        for (const trakChild of boxes(bytes, child.payload, child.end)) {
          if (trakChild.type === "tkhd" && meta.width === null) {
            const size = readTkhdSize(bytes, trakChild.payload, trakChild.end);
            if (size) {
              meta.width = size.width;
              meta.height = size.height;
            }
          }
        }
      }
    }
  }

  return meta;
}

type Box = { type: string; payload: number; end: number };

function boxes(bytes: Buffer, start: number, limit: number): Box[] {
  const result: Box[] = [];
  let offset = start;
  while (offset + 8 <= limit) {
    let size = bytes.readUInt32BE(offset);
    const type = bytes.subarray(offset + 4, offset + 8).toString("ascii");
    let header = 8;
    if (size === 1) {
      if (offset + 16 > limit) {
        break;
      }
      const high = bytes.readUInt32BE(offset + 8);
      const low = bytes.readUInt32BE(offset + 12);
      size = high * 2 ** 32 + low;
      header = 16;
    }
    if (size === 0) {
      size = limit - offset;
    }
    if (size < header || offset + size > limit) {
      break;
    }
    result.push({ type, payload: offset + header, end: offset + size });
    offset += size;
  }
  return result;
}

function readMvhdDuration(
  bytes: Buffer,
  payload: number,
  end: number,
): number | null {
  if (payload + 4 > end) {
    return null;
  }
  const version = bytes[payload];
  try {
    if (version === 1 && payload + 32 <= end) {
      const timescale = bytes.readUInt32BE(payload + 20);
      const duration = Number(bytes.readBigUInt64BE(payload + 24));
      return timescale > 0 ? duration / timescale : null;
    }
    if (payload + 20 <= end) {
      const timescale = bytes.readUInt32BE(payload + 12);
      const duration = bytes.readUInt32BE(payload + 16);
      return timescale > 0 ? duration / timescale : null;
    }
  } catch {
    return null;
  }
  return null;
}

function readTkhdSize(
  bytes: Buffer,
  payload: number,
  end: number,
): { width: number; height: number } | null {
  const version = bytes[payload];
  const widthOffset = version === 1 ? payload + 84 : payload + 76;
  if (widthOffset + 8 > end) {
    return null;
  }
  try {
    const width = bytes.readUInt32BE(widthOffset) / 65536;
    const height = bytes.readUInt32BE(widthOffset + 4) / 65536;
    if (width <= 0 || height <= 0) {
      return null;
    }
    return { width, height };
  } catch {
    return null;
  }
}

function normalizeMime(value: string): string {
  const lower = value.toLowerCase();
  if (lower === "video/x-m4v") {
    return "video/mp4";
  }
  if (lower === "video/x-quicktime") {
    return "video/quicktime";
  }
  return lower;
}
