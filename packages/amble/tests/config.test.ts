import { describe, it, expect } from "vitest";
import { AmbleConfigSchema } from "../src/core/config/schema.js";

describe("config schema", () => {
  // --- Valid configs (claude -p backend, no provider field) ---

  describe("valid configurations", () => {
    const validConfigs = [
      {
        name: "model only",
        config: { model: "claude-sonnet-4-6" },
      },
      {
        name: "model with budget",
        config: { model: "claude-sonnet-4-6", budget: { maxPerSession: 10.0 } },
      },
      {
        name: "model with governance",
        config: { model: "claude-sonnet-4-6", governance: { defaultTier: "critical" } },
      },
      {
        name: "budget with all fields",
        config: { model: "claude-haiku-4-5", budget: { maxPerSession: 50, maxPerCommand: 5, warningThreshold: 0.5 } },
      },
      {
        name: "empty object (model has default)",
        config: {},
      },
      {
        name: "missing model (uses default claude-sonnet-4-6)",
        config: { budget: { maxPerSession: 5 } },
      },
    ];

    for (const { name, config } of validConfigs) {
      it(`accepts: ${name}`, () => {
        const result = AmbleConfigSchema.safeParse(config);
        expect(result.success).toBe(true);
      });
    }

    it("applies default model when omitted", () => {
      const result = AmbleConfigSchema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.model).toBe("claude-sonnet-4-6");
      }
    });
  });

  // --- Invalid configs ---

  describe("invalid configurations", () => {
    const invalidConfigs = [
      { name: "empty model string", config: { model: "" } },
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
    const base = { model: "claude-sonnet-4-6" };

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
    const base = { model: "claude-sonnet-4-6" };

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
