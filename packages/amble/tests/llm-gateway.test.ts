import { describe, it, expect } from "vitest";
import { createGateway } from "../src/core/llm/gateway.js";
import type { LLMMessage } from "../src/core/interfaces/index.js";

function makeMessages(...contents: string[]): readonly LLMMessage[] {
  return contents.map((c, i) => ({
    role: (i === 0 ? "system" : "user") as "system" | "user",
    content: c,
  }));
}

const defaultConfig = {
  provider: "anthropic" as const,
  model: "claude-sonnet-4-20250514",
  apiKeyEnv: "ANTHROPIC_API_KEY",
};

describe("LLM gateway", () => {
  // --- Offline mode ---

  describe("offline mode", () => {
    it("returns usable Gherkin template without API call", async () => {
      const gw = createGateway(defaultConfig);
      const resp = await gw.chat(makeMessages("sys", "Users can log in"), { offline: true });
      expect(resp.model).toBe("offline");
      expect(resp.content).toContain("Feature:");
      expect(resp.content).toContain("Scenario:");
      expect(resp.content).toContain("Given");
      expect(resp.content).toContain("OFFLINE MODE");
      expect(resp.usage.inputTokens).toBe(0);
      expect(resp.usage.outputTokens).toBe(0);
    });

    it("incorporates user intent into offline template", async () => {
      const gw = createGateway(defaultConfig);
      const resp = await gw.chat(makeMessages("sys", "Payment checkout with Stripe"), { offline: true });
      expect(resp.content).toContain("Payment checkout with Stripe");
    });

    it("generates parseable Gherkin in offline mode", async () => {
      const { parseGherkin } = await import("../src/parser/gherkin-parser.js");
      const gw = createGateway(defaultConfig);
      const resp = await gw.chat(makeMessages("sys", "User registration"), { offline: true });
      // Strip comment lines before parsing (comments with # are not standard Gherkin)
      const cleaned = resp.content.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
      const result = parseGherkin(cleaned);
      expect(result.success).toBe(true);
    });

    it("works with empty messages in offline mode", async () => {
      const gw = createGateway(defaultConfig);
      const resp = await gw.chat([], { offline: true });
      expect(resp.model).toBe("offline");
      expect(resp.content).toContain("Feature:");
    });

    it("does not increment spend in offline mode", async () => {
      const gw = createGateway(defaultConfig);
      await gw.chat(makeMessages("sys", "hello"), { offline: true });
      expect(gw.getTotalSpend()).toBe(0);
    });
  });

  // --- Dry-run mode ---

  describe("dry-run mode", () => {
    it("returns estimate without API call", async () => {
      const gw = createGateway(defaultConfig);
      const resp = await gw.chat(makeMessages("sys", "hello"), { dryRun: true });
      expect(resp.model).toBe("dry-run");
      expect(resp.content).toContain("dry-run");
      expect(resp.content).toContain("anthropic");
    });

    it("does not increment spend in dry-run mode", async () => {
      const gw = createGateway(defaultConfig);
      await gw.chat(makeMessages("sys", "hello"), { dryRun: true });
      expect(gw.getTotalSpend()).toBe(0);
    });

    it("dry-run takes priority over budget check", async () => {
      const gw = createGateway({ ...defaultConfig, budget: { maxPerSession: 0.001 } });
      gw._setSpendForTesting(999);
      // Even though spend exceeds budget, dry-run should still work
      const resp = await gw.chat(makeMessages("sys", "hello"), { dryRun: true });
      expect(resp.model).toBe("dry-run");
    });
  });

  // --- Budget enforcement ---

  describe("budget enforcement", () => {
    it("blocks when session budget exceeded", async () => {
      const gw = createGateway({ ...defaultConfig, budget: { maxPerSession: 0.001 } });
      gw._setSpendForTesting(0.002);
      await expect(gw.chat(makeMessages("sys", "hello"), { budget: 0.001 })).rejects.toThrow("Budget exceeded");
    });

    it("blocks when per-call budget exceeded", async () => {
      const gw = createGateway(defaultConfig);
      gw._setSpendForTesting(10);
      await expect(gw.chat(makeMessages("sys", "hello"), { budget: 5 })).rejects.toThrow("Budget exceeded");
    });

    it("does not block when spend is within budget", async () => {
      const gw = createGateway({ ...defaultConfig, budget: { maxPerSession: 100 } });
      gw._setSpendForTesting(0);
      // Without API key, this will throw API key error, not budget error
      await expect(gw.chat(makeMessages("sys", "hello"))).rejects.not.toThrow("Budget exceeded");
    });

    it("offline mode bypasses budget check", async () => {
      const gw = createGateway({ ...defaultConfig, budget: { maxPerSession: 0.001 } });
      gw._setSpendForTesting(999);
      const resp = await gw.chat(makeMessages("sys", "hello"), { offline: true });
      expect(resp.model).toBe("offline");
    });
  });

  // --- Cost estimation ---

  describe("cost estimation", () => {
    it("estimates non-zero cost for non-empty messages", () => {
      const gw = createGateway(defaultConfig);
      const est = gw.estimateCost(makeMessages("system prompt", "generate login feature specs"));
      expect(est.estimatedInputTokens).toBeGreaterThan(0);
      expect(est.estimatedOutputTokens).toBeGreaterThan(0);
      expect(est.estimatedCostUsd).toBeGreaterThan(0);
    });

    it("estimates zero cost for ollama", () => {
      const gw = createGateway({ provider: "ollama", model: "llama3", ollamaUrl: "http://localhost:11434" });
      const est = gw.estimateCost(makeMessages("sys", "hello"));
      expect(est.estimatedCostUsd).toBe(0);
    });

    it("estimates higher cost for longer messages", () => {
      const gw = createGateway(defaultConfig);
      const short = gw.estimateCost(makeMessages("sys", "hi"));
      const long = gw.estimateCost(makeMessages("sys", "a".repeat(10000)));
      expect(long.estimatedCostUsd).toBeGreaterThan(short.estimatedCostUsd);
    });

    it("estimates cost for empty messages array", () => {
      const gw = createGateway(defaultConfig);
      const est = gw.estimateCost([]);
      expect(est.estimatedInputTokens).toBe(0);
      expect(est.estimatedCostUsd).toBeGreaterThanOrEqual(0);
    });
  });

  // --- Provider and spend ---

  describe("provider identity and spend tracking", () => {
    it("returns configured provider", () => {
      expect(createGateway(defaultConfig).getProvider()).toBe("anthropic");
      expect(createGateway({ provider: "openai", model: "gpt-4o", apiKeyEnv: "K" }).getProvider()).toBe("openai");
      expect(createGateway({ provider: "ollama", model: "llama3" }).getProvider()).toBe("ollama");
    });

    it("starts with zero spend", () => {
      const gw = createGateway(defaultConfig);
      expect(gw.getTotalSpend()).toBe(0);
    });

    it("spend is isolated per gateway instance", () => {
      const gw1 = createGateway(defaultConfig);
      const gw2 = createGateway(defaultConfig);
      gw1._setSpendForTesting(5);
      expect(gw1.getTotalSpend()).toBe(5);
      expect(gw2.getTotalSpend()).toBe(0);
    });
  });

  // --- API key validation (without real API calls) ---

  describe("API key handling", () => {
    it("throws when Anthropic API key env var is missing", async () => {
      const gw = createGateway({ provider: "anthropic", model: "test", apiKeyEnv: "NONEXISTENT_KEY_12345" });
      await expect(gw.chat(makeMessages("sys", "hello"))).rejects.toThrow("API key not found");
    });

    it("throws when OpenAI API key env var is missing", async () => {
      const gw = createGateway({ provider: "openai", model: "test", apiKeyEnv: "NONEXISTENT_KEY_12345" });
      await expect(gw.chat(makeMessages("sys", "hello"))).rejects.toThrow("API key not found");
    });

    it("isAvailable returns false when no API key env set and no apiKey", async () => {
      const gw = createGateway({ provider: "anthropic", model: "test", apiKeyEnv: "NONEXISTENT_KEY_12345" });
      expect(await gw.isAvailable()).toBe(false);
    });

    it("isAvailable returns true for ollama (local)", async () => {
      const gw = createGateway({ provider: "ollama", model: "llama3" });
      expect(await gw.isAvailable()).toBe(true);
    });

    it("isAvailable returns false when neither apiKey nor apiKeyEnv configured", async () => {
      const gw = createGateway({ provider: "anthropic", model: "test" });
      expect(await gw.isAvailable()).toBe(false);
    });

    it("isAvailable returns true when apiKey is set directly in config", async () => {
      const gw = createGateway({ provider: "anthropic", model: "test", apiKey: "sk-ant-test-key" });
      expect(await gw.isAvailable()).toBe(true);
    });
  });
});
