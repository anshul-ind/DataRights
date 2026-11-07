import type { ApiEnv } from "@datarights/shared";

import type { AiAnalyzeInput, AiProvider } from "./types.js";

type OpenAiChatResponse = {
  choices?: Array<{ message?: { content?: string | null } }>;
  error?: { message?: string };
};

/**
 * REAL provider: OpenAI Chat Completions with JSON object output.
 * Uses metadata + short byte prefix only (no full-file base64) to control token cost.
 * Requires OPENAI_API_KEY when AI_PROVIDER=real.
 */
export function createRealAiProvider(config: ApiEnv): AiProvider {
  const model = config.OPENAI_MODEL;

  return {
    id: "openai",
    async analyze(input: AiAnalyzeInput) {
      const key = config.OPENAI_API_KEY?.trim();
      if (!key) {
        throw new Error("OPENAI_API_KEY is not set (REAL AI mode)");
      }

      const samplePrefix = input.bytes.subarray(0, Math.min(256, input.bytes.length));
      const body = {
        model,
        response_format: { type: "json_object" as const },
        messages: [
          {
            role: "system" as const,
            content:
              "You are a data-quality reviewer for a contributor marketplace. Respond with a compact JSON object only: {\"verdict\":\"pass\"|\"warn\"|\"fail\",\"score\":0-100,\"summary\":\"one sentence\",\"findings\":[{\"code\":\"string\",\"severity\":\"info|warn|fail\",\"message\":\"string\"}]}. Never include personal data.",
          },
          {
            role: "user" as const,
            content: JSON.stringify({
              assetId: input.assetId,
              assetType: input.assetType,
              mimeType: input.mimeType,
              sizeBytes: input.sizeBytes,
              checksumSha256: input.checksumSha256,
              structuralVerdict: input.structuralResult.verdict,
              structuralFindings: input.structuralResult.findings.slice(0, 20),
              bytePrefixHex: samplePrefix.toString("hex"),
            }),
          },
        ],
      };

      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const json = (await res.json()) as OpenAiChatResponse;
      if (!res.ok) {
        throw new Error(
          json.error?.message ?? `OpenAI request failed (${res.status})`,
        );
      }

      const text = json.choices?.[0]?.message?.content ?? "";
      let parsed: {
        verdict?: string;
        score?: number;
        summary?: string;
        findings?: Array<{
          code?: string;
          severity?: string;
          message?: string;
        }>;
      };
      try {
        parsed = JSON.parse(text) as typeof parsed;
      } catch {
        throw new Error("OpenAI returned non-JSON content");
      }

      const verdictRaw = String(parsed.verdict ?? "warn").toLowerCase();
      const verdict =
        verdictRaw === "pass" || verdictRaw === "fail" || verdictRaw === "warn"
          ? verdictRaw
          : "warn";

      const score =
        typeof parsed.score === "number" && Number.isFinite(parsed.score)
          ? Math.max(0, Math.min(100, Math.round(parsed.score)))
          : null;

      return {
        verdict,
        score,
        report: {
          phase: "D",
          providerMode: "REAL",
          summary:
            parsed.summary ??
            "REAL: Model returned a verdict without summary text.",
          structural: input.structuralResult,
          modelLabel: model,
        },
        providerMeta: {
          model,
          rawFindingsCount: parsed.findings?.length ?? 0,
        },
      };
    },
  };
}
