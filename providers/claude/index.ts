import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { mockGenerate } from "../common/mock-generator.js";
import { AiProvider, GenerateRequest, GenerateResult, ProviderError } from "../common/types.js";

const log = childLogger("provider:claude");

export class ClaudeProvider implements AiProvider {
  readonly name = "claude" as const;

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    // Mock is an explicit offline mode only (see openai provider note).
    if (env.useMockProviders) {
      log.debug({ model: req.model }, "mock mode: using deterministic mock generator");
      return mockGenerate(req);
    }
    if (!env.anthropicApiKey) {
      throw new ProviderError("claude", "ANTHROPIC_API_KEY not configured (live mode)");
    }

    let res: Response;
    try {
      res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": env.anthropicApiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: req.model,
          max_tokens: req.maxOutputTokens ?? 1024,
          system: req.systemPrompt,
          messages: [{ role: "user", content: req.prompt }],
          temperature: req.temperature ?? 0.7,
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new ProviderError("claude", `network error: ${String(err)}`, err);
    }

    if (!res.ok) {
      const body = await res.text();
      throw new ProviderError("claude", `HTTP ${res.status}: ${body.slice(0, 400)}`);
    }

    const data: any = await res.json();
    const text = (data.content ?? []).map((b: any) => b.text ?? "").join("");
    return {
      text,
      inputTokens: data.usage?.input_tokens ?? Math.ceil(req.prompt.length / 4),
      outputTokens: data.usage?.output_tokens ?? Math.ceil(text.length / 4),
      raw: data,
    };
  }
}
