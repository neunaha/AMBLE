/**
 * LLM Gateway — centralized door for all AI calls.
 * Implements LLMGateway interface with offline, dry-run, budget enforcement.
 * Dispatches to provider-specific adapters.
 */

import type {
  LLMGateway,
  LLMGatewayOptions,
  LLMMessage,
  LLMResponse,
  LLMCostEstimate,
  LLMProvider,
} from "../interfaces/index.js";
import type { AmbleConfig } from "../config/schema.js";
import { logger } from "../../utils/logger.js";

const MODULE = "core/llm/gateway";

interface GatewayConfig {
  readonly provider: LLMProvider;
  readonly model: string;
  readonly apiKey?: string;          // Actual key (from config file)
  readonly apiKeyEnv?: string;       // Env var name (fallback)
  readonly ollamaUrl?: string;
  readonly budget?: { readonly maxPerSession?: number };
}

interface InternalGateway extends LLMGateway {
  _setSpendForTesting(amount: number): void;
}

function resolveApiKey(config: GatewayConfig): string | undefined {
  // Priority: config.apiKey (saved in file) > env var > undefined
  if (config.apiKey) return config.apiKey;
  if (config.apiKeyEnv) return process.env[config.apiKeyEnv];
  return undefined;
}

export function createGateway(config: GatewayConfig): InternalGateway {
  let totalSpend = 0;

  const estimateTokens = (messages: readonly LLMMessage[]): number => {
    return messages.reduce((sum, m) => sum + Math.ceil(m.content.length / 4), 0);
  };

  const gateway: InternalGateway = {
    async chat(
      messages: readonly LLMMessage[],
      options?: LLMGatewayOptions,
    ): Promise<LLMResponse> {
      // Offline mode — generate usable Gherkin template from intent
      if (options?.offline) {
        logger.debug(MODULE, "Offline mode — returning template", { provider: config.provider });
        const userMsg = messages.find((m) => m.role === "user");
        const intent = userMsg?.content ?? "Feature description";
        return {
          content: buildOfflineTemplate(intent),
          model: "offline",
          usage: { inputTokens: 0, outputTokens: 0 },
        };
      }

      // Dry-run mode — estimate only
      if (options?.dryRun) {
        const estimate = gateway.estimateCost(messages);
        logger.debug(MODULE, "Dry-run mode — cost estimate only", { estimatedCostUsd: estimate.estimatedCostUsd });
        return {
          content: `[dry-run] Would call ${config.provider}/${config.model}. Estimated cost: $${estimate.estimatedCostUsd.toFixed(4)}`,
          model: "dry-run",
          usage: {
            inputTokens: estimate.estimatedInputTokens,
            outputTokens: estimate.estimatedOutputTokens,
          },
        };
      }

      // Budget enforcement
      const budgetLimit = options?.budget ?? config.budget?.maxPerSession;
      if (budgetLimit !== undefined && totalSpend >= budgetLimit) {
        logger.warn(MODULE, "Budget exceeded", { spent: totalSpend, limit: budgetLimit });
        throw new Error(
          `Budget exceeded: spent $${totalSpend.toFixed(4)}, limit $${budgetLimit.toFixed(4)}. Use --budget to increase or --offline to skip AI.`,
        );
      }

      // Dispatch to provider adapter
      logger.debug(MODULE, "LLM API call", { provider: config.provider, model: config.model, estimatedTokens: estimateTokens(messages) });
      const response = await callProvider(config, messages);

      // Track spend
      const cost = estimateResponseCost(config.provider, response.usage);
      totalSpend += cost;

      logger.debug(MODULE, "LLM API response", { provider: config.provider, inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens, totalSpend });
      return response;
    },

    estimateCost(messages: readonly LLMMessage[]): LLMCostEstimate {
      const inputTokens = estimateTokens(messages);
      const estimatedOutputTokens = Math.max(500, inputTokens * 2);
      const costPerInputToken = getCostPerToken(config.provider, "input");
      const costPerOutputToken = getCostPerToken(config.provider, "output");

      return {
        estimatedInputTokens: inputTokens,
        estimatedOutputTokens,
        estimatedCostUsd:
          inputTokens * costPerInputToken +
          estimatedOutputTokens * costPerOutputToken,
      };
    },

    async isAvailable(): Promise<boolean> {
      if (config.provider === "ollama") {
        return true;
      }
      return resolveApiKey(config) !== undefined;
    },

    getProvider(): LLMProvider {
      return config.provider;
    },

    getTotalSpend(): number {
      return totalSpend;
    },

    _setSpendForTesting(amount: number): void {
      totalSpend = amount;
    },
  };

  return gateway;
}

// --- Provider dispatch ---

async function callProvider(
  config: GatewayConfig,
  messages: readonly LLMMessage[],
): Promise<LLMResponse> {
  switch (config.provider) {
    case "anthropic":
      return callAnthropic(config, messages);
    case "openai":
      return callOpenAI(config, messages);
    case "ollama":
      return callOllama(config, messages);
    default:
      throw new Error(`Unsupported provider: ${config.provider as string}`);
  }
}

async function callAnthropic(
  config: GatewayConfig,
  messages: readonly LLMMessage[],
): Promise<LLMResponse> {
  const apiKey = resolveApiKey(config);
  if (!apiKey) {
    throw new Error(
      `Anthropic API key not found. Run 'amble init' to set up your API key.`,
    );
  }

  // Phase 1: simple HTTP call. Phase 4: replace with Agent SDK.
  const systemMsg = messages.find((m) => m.role === "system");
  const userMsgs = messages.filter((m) => m.role !== "system");

  const body = {
    model: config.model,
    max_tokens: 4096,
    system: systemMsg?.content ?? "",
    messages: userMsgs.map((m) => ({ role: m.role, content: m.content })),
  };

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const text = await resp.text();
    logger.error(MODULE, "LLM API error", { provider: config.provider, status: "http-error" });
    throw new Error(`Anthropic API error (${resp.status}): ${text}`);
  }

  const data = (await resp.json()) as {
    content: Array<{ text: string }>;
    model: string;
    usage: { input_tokens: number; output_tokens: number };
  };

  return {
    content: data.content[0]?.text ?? "",
    model: data.model,
    usage: {
      inputTokens: data.usage.input_tokens,
      outputTokens: data.usage.output_tokens,
    },
  };
}

async function callOpenAI(
  config: GatewayConfig,
  messages: readonly LLMMessage[],
): Promise<LLMResponse> {
  const apiKey = resolveApiKey(config);
  if (!apiKey) {
    throw new Error(
      `OpenAI API key not found. Run 'amble init' to set up your API key.`,
    );
  }

  const body = {
    model: config.model,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  };

  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const text = await resp.text();
    logger.error(MODULE, "LLM API error", { provider: config.provider, status: "http-error" });
    throw new Error(`OpenAI API error (${resp.status}): ${text}`);
  }

  const data = (await resp.json()) as {
    choices: Array<{ message: { content: string } }>;
    model: string;
    usage: { prompt_tokens: number; completion_tokens: number };
  };

  return {
    content: data.choices[0]?.message.content ?? "",
    model: data.model,
    usage: {
      inputTokens: data.usage.prompt_tokens,
      outputTokens: data.usage.completion_tokens,
    },
  };
}

async function callOllama(
  config: GatewayConfig,
  messages: readonly LLMMessage[],
): Promise<LLMResponse> {
  const url = config.ollamaUrl ?? "http://localhost:11434";

  const body = {
    model: config.model,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    stream: false,
  };

  const resp = await fetch(`${url}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const text = await resp.text();
    logger.error(MODULE, "LLM API error", { provider: config.provider, status: "http-error" });
    throw new Error(`Ollama API error (${resp.status}): ${text}`);
  }

  const data = (await resp.json()) as {
    message: { content: string };
    model: string;
    prompt_eval_count?: number;
    eval_count?: number;
  };

  return {
    content: data.message.content,
    model: data.model,
    usage: {
      inputTokens: data.prompt_eval_count ?? 0,
      outputTokens: data.eval_count ?? 0,
    },
  };
}

// --- Offline template ---

function buildOfflineTemplate(intentText: string): string {
  // Extract a feature name from the intent (first meaningful phrase)
  const featureName = extractFeatureName(intentText);

  return `Feature: ${featureName}
  ${intentText}

  # [OFFLINE MODE] This is a template. Edit the scenarios below to match your intent.
  # Remove this comment block when done.
  # Run 'amble spec generate' without --offline to use AI generation.

  Scenario: Happy path — successful operation
    Given a valid precondition
    When the user performs the main action
    Then the expected outcome occurs

  Scenario: Error case — invalid input
    Given an invalid precondition
    When the user performs the main action
    Then an appropriate error is returned

  Scenario Outline: Parameterized variations
    Given a precondition with "<input>"
    When the user performs the action
    Then the result is "<expected>"

    Examples:
      | input   | expected |
      | valid   | success  |
      | invalid | error    |
      | empty   | error    |
`;
}

function extractFeatureName(intent: string): string {
  // Take first line or first 60 chars, clean up
  const firstLine = intent.split("\n")[0] ?? intent;
  const cleaned = firstLine
    .replace(/^generate\s+(gherkin\s+)?(specifications?\s+)?(for\s+)?/i, "")
    .replace(/['"]/g, "")
    .trim();
  const capped = cleaned.length > 60 ? cleaned.slice(0, 60) + "..." : cleaned;
  // Capitalize first letter
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}

// --- Cost estimation ---

function getCostPerToken(
  provider: LLMProvider,
  direction: "input" | "output",
): number {
  const rates: Record<LLMProvider, { input: number; output: number }> = {
    anthropic: { input: 0.000003, output: 0.000015 }, // Sonnet pricing
    openai: { input: 0.0000025, output: 0.00001 }, // GPT-4o pricing
    ollama: { input: 0, output: 0 }, // Local, free
  };
  return rates[provider][direction];
}

function estimateResponseCost(
  provider: LLMProvider,
  usage: { inputTokens: number; outputTokens: number },
): number {
  return (
    usage.inputTokens * getCostPerToken(provider, "input") +
    usage.outputTokens * getCostPerToken(provider, "output")
  );
}
