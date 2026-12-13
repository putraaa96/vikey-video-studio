import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { mockGenerate } from "../common/mock-generator.js";
import { AiProvider, GenerateRequest, GenerateResult, ProviderError } from "../common/types.js";

const log = childLogger("provider:gemini");

export class GeminiProvider implements AiProvider {
  readonly name = "gemini" as const;

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    // Mock is an explicit offline mode only (see openai provider note).
    if (env.useMockProviders) {
      log.debug({ model: req.model }, "mock mode: using deterministic mock generator");
      return mockGenerate(req);
    }
    if (!env.geminiApiKey) {
      throw new ProviderError("gemini", "GEMINI_API_KEY not configured (live mode)");
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${req.model}:generateContent?key=${env.geminiApiKey}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: req.prompt }] }],
          systemInstruction: req.systemPrompt ? { parts: [{ text: req.systemPrompt }] } : undefined,
          generationConfig: {
            temperature: req.temperature ?? 0.7,
            maxOutputTokens: req.maxOutputTokens ?? 1024,
            ...(req.jsonMode ? { responseMimeType: "application/json" } : {}),
          },
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new ProviderError("gemini", `network error: ${String(err)}`, err);
    }

    if (!res.ok) {
      const body = await res.text();
      throw new ProviderError("gemini", `HTTP ${res.status}: ${body.slice(0, 400)}`);
    }

    const data: any = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
    return {
      text,
      inputTokens: data.usageMetadata?.promptTokenCount ?? Math.ceil(req.prompt.length / 4),
      outputTokens: data.usageMetadata?.candidatesTokenCount ?? Math.ceil(text.length / 4),
      raw: data,
    };
  }
}
