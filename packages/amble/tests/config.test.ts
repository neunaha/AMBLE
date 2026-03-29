import { describe, it, expect } from "vitest";
import { AmbleConfigSchema } from "../src/core/config/schema.js";

describe("config schema", () => {
  // --- Valid configs (all 3 providers) ---

  describe("valid configurations", () => {
    const validConfigs = [
      {
        name: "anthropic with budget",
        config: { provider: "anthropic", model: "claude-sonnet-4-20250514", apiKeyEnv: "ANTHROPIC_API_KEY", budget: { maxPerSession: 10.0 } },
      },
      {
        name: "openai without budget",
        config: { provider: "openai", model: "gpt-4o", apiKeyEnv: "OPENAI_API_KEY" },
      },
      {
        name: "ollama with custom URL",
        config: { provider: "ollama", model: "llama3", ollamaUrl: "http://localhost:11434" },
      },
      {
        name: "minimal anthropic (no budget, no governance)",
        config: { provider: "anthropic", model: "claude-haiku-4-5-20251001" },
      },
      {
        name: "with governance override",
        config: { provider: "anthropic", model: "claude-sonnet-4-20250514", governance: { defaultTier: "critical" } },
      },
      {
        name: "budget with all fields",
        config: { provider: "openai", model: "gpt-4o-mini", apiKeyEnv: "KEY", budget: { maxPerSession: 50, maxPerCommand: 5, warningThreshold: 0.5 } },
      },
    ];

    for (const { name, config } of validConfigs) {
      it(`accepts: ${name}`, () => {
        const result = AmbleConfigSchema.safeParse(config);
        expect(result.success).toBe(true);
      });
    }
  });

  // --- Invalid configs ---

  describe("invalid configurations", () => {
    const invalidConfigs = [
      { name: "unknown provider", config: { provider: "gemini", model: "pro" } },
      { name: "empty provider string", config: { provider: "", model: "test" } },
      { name: "empty model string", config: { provider: "anthropic", model: "" } },
      { name: "missing provider entirely", config: { model: "claude-sonnet-4-20250514" } },
      { name: "missing model entirely", config: { provider: "anthropic" } },
      { name: "empty object", config: {} },
      { name: "null input", config: null },
      { name: "string input", config: "not an object" },
      { name: "number input", config: 42 },
      { name: "array input", config: [1, 2, 3] },
      { name: "invalid ollama URL (not a URL)", config: { provider: "ollama", model: "llama3", ollamaUrl: "not-a-url" } },
    ];

    for (const { name, config } of invalidConfigs) {
      it(`rejects: ${name}`, () => {
        const result = AmbleConfigSchema.safeParse(config);
        expect(result.success).toBe(false);
      });
    }
  });

  // --- Budget edge cases ---

  describe("budget validation", () => {
    const base = { provider: "anthropic" as const, model: "claude-sonnet-4-20250514" };

    it("rejects negative maxPerSession", () => {
      const result = AmbleConfigSchema.safeParse({ ...base, budget: { maxPerSession: -5 } });
      expect(result.success).toBe(false);
    });

    it("rejects zero maxPerSession", () => {
      const result = AmbleConfigSchema.safeParse({ ...base, budget: { maxPerSession: 0 } });
      expect(result.success).toBe(false);
    });

    it("rejects warningThreshold above 1", () => {
      const result = AmbleConfigSchema.safeParse({ ...base, budget: { warningThreshold: 1.5 } });
      expect(result.success).toBe(false);
    });

    it("rejects warningThreshold below 0", () => {
      const result = AmbleConfigSchema.safeParse({ ...base, budget: { warningThreshold: -0.1 } });
      expect(result.success).toBe(false);
    });

    it("accepts warningThreshold at boundaries (0 and 1)", () => {
      expect(AmbleConfigSchema.safeParse({ ...base, budget: { warningThreshold: 0 } }).success).toBe(true);
      expect(AmbleConfigSchema.safeParse({ ...base, budget: { warningThreshold: 1 } }).success).toBe(true);
    });

    it("accepts very large budget", () => {
      const result = AmbleConfigSchema.safeParse({ ...base, budget: { maxPerSession: 999999 } });
      expect(result.success).toBe(true);
    });

    it("accepts very small positive budget", () => {
      const result = AmbleConfigSchema.safeParse({ ...base, budget: { maxPerSession: 0.001 } });
      expect(result.success).toBe(true);
    });
  });

  // --- Governance edge cases ---

  describe("governance validation", () => {
    const base = { provider: "anthropic" as const, model: "claude-sonnet-4-20250514" };

    const validTiers = ["critical", "important", "standard", "routine"] as const;
    for (const tier of validTiers) {
      it(`accepts governance tier: ${tier}`, () => {
        const result = AmbleConfigSchema.safeParse({ ...base, governance: { defaultTier: tier } });
        expect(result.success).toBe(true);
      });
    }

    it("rejects unknown governance tier", () => {
      const result = AmbleConfigSchema.safeParse({ ...base, governance: { defaultTier: "unknown" } });
      expect(result.success).toBe(false);
    });
  });
});
