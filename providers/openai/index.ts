import { env } from "../../core/env.js";
import { childLogger } from "../../core/logger/index.js";
import { mockGenerate } from "../common/mock-generator.js";
import { AiProvider, GenerateRequest, GenerateResult, ProviderError } from "../common/types.js";

const log = childLogger("provider:openai");

export class OpenAiProvider implements AiProvider {
  readonly name = "openai" as const;

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    // Mock is an explicit offline mode only. In live mode a missing key or a
    // failed API call must fail loudly — silently returning mock content
    // would disguise an outage as a "successful" script.
    if (env.useMockProviders) {
      log.debug({ model: req.model }, "mock mode: using deterministic mock generator");
      return mockGenerate(req);
    }
    if (!env.openaiApiKey) {
      throw new ProviderError("openai", "OPENAI_API_KEY not configured (live mode)");
    }

    let res: Response;
    try {
      res = await fetch(`${env.openaiBaseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: req.model,
          messages: [
            ...(req.systemPrompt ? [{ role: "system", content: req.systemPrompt }] : []),
            { role: "user", content: req.prompt },
          ],
          temperature: req.temperature ?? 0.7,
          max_tokens: req.maxOutputTokens ?? 1024,
          ...(req.jsonMode ? { response_format: { type: "json_object" } } : {}),
          ...(req.extraBody ?? {}),
        }),
        signal: AbortSignal.timeout(180_000),
      });
    } catch (err) {
      throw new ProviderError("openai", `network error: ${String(err)}`, err);
    }

    if (!res.ok) {
      const body = await res.text();
      throw new ProviderError("openai", `HTTP ${res.status}: ${body.slice(0, 400)}`);
    }

    const data: any = await res.json();
    const text = data.choices?.[0]?.message?.content ?? "";
    return {
      text,
      inputTokens: data.usage?.prompt_tokens ?? Math.ceil(req.prompt.length / 4),
      outputTokens: data.usage?.completion_tokens ?? Math.ceil(text.length / 4),
      raw: data,
    };
  }
}
