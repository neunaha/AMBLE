import { describe, it, expect } from "vitest";
import { AmbleConfigSchema } from "../src/core/config/schema.js";

describe("config schema", () => {
  // --- Valid configs (claude -p backend, model selection delegated to Claude Code) ---

  describe("valid configurations", () => {
    const validConfigs = [
      {
        name: "empty object",
        config: {},
      },
      {
        name: "with budget",
        config: { budget: { maxPerSession: 10.0 } },
      },
      {
        name: "with governance",
        config: { governance: { defaultTier: "critical" } },
      },
      {
        name: "budget and governance",
        config: { budget: { maxPerSession: 5 }, governance: { defaultTier: "standard" } },
      },
    ];

    for (const { name, config } of validConfigs) {
      it(`accepts: ${name}`, () => {
        const result = AmbleConfigSchema.safeParse(config);
        expect(result.success).toBe(true);
      });
    }

    it("accepts and strips unknown fields (model field is now ignored)", () => {
      const result = AmbleConfigSchema.safeParse({ model: "claude-sonnet-4-6" });
      expect(result.success).toBe(true);
    });
  });

  // --- Invalid configs ---

  describe("invalid configurations", () => {
    const invalidConfigs = [
      { name: "null input", config: null },
      { name: "string input", config: "not an object" },
      { name: "number input", config: 42 },
      { name: "array input", config: [1, 2, 3] },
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
    it("rejects negative maxPerSession", () => {
      const result = AmbleConfigSchema.safeParse({ budget: { maxPerSession: -5 } });
      expect(result.success).toBe(false);
    });

    it("rejects zero maxPerSession", () => {
      const result = AmbleConfigSchema.safeParse({ budget: { maxPerSession: 0 } });
      expect(result.success).toBe(false);
    });

    it("accepts very large budget", () => {
      const result = AmbleConfigSchema.safeParse({ budget: { maxPerSession: 999999 } });
      expect(result.success).toBe(true);
    });

    it("accepts very small positive budget", () => {
      const result = AmbleConfigSchema.safeParse({ budget: { maxPerSession: 0.001 } });
      expect(result.success).toBe(true);
    });
  });

  // --- Governance edge cases ---

  describe("governance validation", () => {
    const validTiers = ["critical", "important", "standard", "routine"] as const;
    for (const tier of validTiers) {
      it(`accepts governance tier: ${tier}`, () => {
        const result = AmbleConfigSchema.safeParse({ governance: { defaultTier: tier } });
        expect(result.success).toBe(true);
      });
    }
  });
});
