/**
 * LLMGateway — the single door for all AI calls.
 * Gateway invokes `claude -p` subprocess per ADR-023; no provider SDK imports anywhere.
 */

export type LLMProvider = "anthropic" | "openai" | "ollama";

export interface LLMMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface LLMUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface LLMResponse {
  readonly content: string;
  readonly model: string;
  readonly usage: LLMUsage;
}

export interface LLMCostEstimate {
  readonly estimatedInputTokens: number;
  readonly estimatedOutputTokens: number;
  readonly estimatedCostUsd: number;
}

export interface LLMGatewayOptions {
  readonly budget?: number;
  readonly offline?: boolean;
  readonly dryRun?: boolean;
  readonly maxRetries?: number;
}

export interface LLMGateway {
  chat(
    messages: readonly LLMMessage[],
    options?: LLMGatewayOptions,
  ): Promise<LLMResponse>;

  estimateCost(
    messages: readonly LLMMessage[],
  ): LLMCostEstimate;

  isAvailable(): Promise<boolean>;

  getProvider(): LLMProvider;

  getTotalSpend(): number;
}
