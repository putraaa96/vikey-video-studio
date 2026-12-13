// Every provider (gemini, claude, openai, deepseek) implements this
// interface. Agents never see providers directly — they only ever talk to
// the AI Gateway (core/router), which picks a provider based on
// config/models.json and calls it through this interface.

export interface GenerateRequest {
  model: string;
  systemPrompt?: string;
  prompt: string;
  jsonMode: boolean;
  maxOutputTokens?: number;
  temperature?: number;
  /**
   * Field tambahan untuk body request OpenAI-compatible (gateway Vikey), mis.
   * { thinking: { type: "disabled" } } — tanpa ini Sonnet via gateway bisa
   * menghabiskan seluruh max_tokens untuk penalaran internal dan membalas kosong.
   */
  extraBody?: Record<string, unknown>;
}

export interface GenerateResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  raw?: unknown;
}

export interface AiProvider {
  readonly name: "openai" | "claude" | "gemini" | "deepseek";
  generate(req: GenerateRequest): Promise<GenerateResult>;
}

export class ProviderError extends Error {
  constructor(
    public provider: string,
    message: string,
    public cause?: unknown,
  ) {
    super(`[${provider}] ${message}`);
    this.name = "ProviderError";
  }
}
