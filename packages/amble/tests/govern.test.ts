/**
 * Governance classifier tests — classifyFragment, classifyAll, isHigherRisk, TIER_ORDER.
 */

import { describe, it, expect, vi } from "vitest";
import { classifyFragment, classifyAll, classifyFeature } from "../src/core/govern/classifier.js";
import { isHigherRisk, TIER_ORDER } from "../src/core/govern/rules.js";
import { logger } from "../src/utils/logger.js";
import type { SpecFragment, LLMGateway } from "../src/core/interfaces/index.js";

// ---------------------------------------------------------------------------
// Test helper
// ---------------------------------------------------------------------------

function makeFragment(featureName: string, stepTexts: string[]): SpecFragment {
  return {
    schema_version: 1,
    amble_version: "0.1.0",
    feature: featureName,
    nodes: [
      { id: "f1", type: "feature", name: featureName },
      ...stepTexts.map((text, i) => ({
        id: `step-${i}`,
        type: "step" as const,
        keyword: "When" as const,
        text,
        scenarioId: "sc1",
      })),
    ],
    edges: [],
  };
}

// ---------------------------------------------------------------------------
// classifyFragment — tier assignment
// ---------------------------------------------------------------------------

describe("classifyFragment", () => {
  it("assigns Critical tier to a payment feature", () => {
    const fragment = makeFragment("process-payment", [
      "the user submits a payment of $50",
      "the billing system processes the charge via Stripe",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Critical");
  });

  it("assigns Critical tier to an auth/login feature", () => {
    const fragment = makeFragment("user-login", [
      "the user navigates to the login flow",
      "the authentication service validates credentials and starts a session",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Critical");
  });

  it("assigns Important tier to a user-notification feature", () => {
    const fragment = makeFragment("user-notification", [
      "the system sends an email notification to the user",
      "the user receives an alert about their account status",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Important");
  });

  it("assigns Standard tier to a search feature", () => {
    const fragment = makeFragment("product-search", [
      "the user enters a query in the search box",
      "the system filters results and displays paginated items",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Standard");
  });

  it("assigns Routine tier to a display/UI feature", () => {
    const fragment = makeFragment("theme-display", [
      "the user views the color theme of the application",
      "the layout shows the correct icon and label for each section",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Routine");
  });

  it("returns Standard with confidence 0 when no keywords match", () => {
    const fragment = makeFragment("xyz-completely-neutral", [
      "something happens",
      "another thing occurs",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Standard");
    expect(result.confidence).toBe(0);
  });

  it("returns non-empty reasons array for a Critical feature", () => {
    const fragment = makeFragment("auth-flow", [
      "the user completes the login flow via the authentication service",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Critical");
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it("returns matchedKeywords array with matched keywords", () => {
    const fragment = makeFragment("payment-processing", [
      "the system charges the user's credit card",
    ]);
    const result = classifyFragment(fragment);
    expect(Array.isArray(result.matchedKeywords)).toBe(true);
    expect(result.matchedKeywords.length).toBeGreaterThan(0);
  });

  it("returns featureName matching fragment.feature", () => {
    const fragment = makeFragment("my-feature", ["the user does something"]);
    const result = classifyFragment(fragment);
    expect(result.featureName).toBe("my-feature");
  });

  it("confidence is between 0 and 1 inclusive for matched tier", () => {
    const fragment = makeFragment("login-auth", [
      "the user enters credentials and logs in",
    ]);
    const result = classifyFragment(fragment);
    expect(result.confidence).toBeGreaterThanOrEqual(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  it("does NOT assign Critical when 'authenticated' appears only as a precondition", () => {
    // Regression: old single-word "auth" rule triggered Critical for every feature that
    // required authentication as a Given precondition, even when the feature was unrelated to auth.
    const fragment = makeFragment("trade-execution", [
      "Given the user is authenticated",
      "When the user places a market order for 100 shares",
      "Then the order is submitted to the exchange",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).not.toBe("Critical");
  });
});

// ---------------------------------------------------------------------------
// classifyAll
// ---------------------------------------------------------------------------

describe("classifyAll", () => {
  it("returns a map with one entry per fragment", () => {
    const fragments: SpecFragment[] = [
      makeFragment("feature-a", ["user logs in"]),
      makeFragment("feature-b", ["user searches for products"]),
      makeFragment("feature-c", ["user views color theme"]),
    ];
    const result = classifyAll(fragments);
    expect(result.size).toBe(3);
    expect(result.has("feature-a")).toBe(true);
    expect(result.has("feature-b")).toBe(true);
    expect(result.has("feature-c")).toBe(true);
  });

  it("emits an over-classification warning when >60% of features are Critical", () => {
    // 4 of 5 features → 80% Critical → should trigger logger.warn
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      // Each Critical fragment has 2+ phrase matches so confidence >= 0.08 floor
      const fragments: SpecFragment[] = [
        makeFragment("login-feature", ["the user completes the login flow via the authentication service"]),
        makeFragment("payment-feature", ["the payment gateway routes charges through the billing system"]),
        makeFragment("mfa-feature", ["two-factor authentication uses token rotation for session security"]),
        makeFragment("fraud-feature", ["fraud detection triggers account takeover prevention alert"]),
        makeFragment("search-feature", ["the user filters results by price and category"]),
      ];
      classifyAll(fragments);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.stringContaining("Over-classification"),
        expect.any(Object),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// classifyFeature — LLM-based path with keyword fallback
// ---------------------------------------------------------------------------

function makeMockGateway(
  responseContent: string,
  available = true,
): LLMGateway {
  return {
    chat: vi.fn().mockResolvedValue({
      content: responseContent,
      model: "test-model",
      usage: { inputTokens: 100, outputTokens: 50 },
    }),
    isAvailable: vi.fn().mockResolvedValue(available),
    estimateCost: vi.fn().mockReturnValue({
      estimatedInputTokens: 100,
      estimatedOutputTokens: 50,
      estimatedCostUsd: 0.001,
    }),
    getProvider: vi.fn().mockReturnValue("anthropic" as const),
    getTotalSpend: vi.fn().mockReturnValue(0),
  };
}

describe("classifyFeature", () => {
  it("returns LLM tier when gateway responds with valid JSON and high confidence", async () => {
    const gateway = makeMockGateway(
      '{"tier":"Critical","confidence":0.9,"reasons":["ML prediction affecting health"]}',
    );
    const fragment = makeFragment("ai-prediction-with-explainability", [
      "the model predicts patient risk scores",
    ]);
    const result = await classifyFeature(fragment, gateway);
    expect(result.tier).toBe("Critical");
    expect(result.confidence).toBe(0.9);
    expect(result.reasons).toContain("ML prediction affecting health");
    expect(result.matchedKeywords).toEqual([]);
  });

  it("falls back to keyword classifier when LLM returns invalid JSON", async () => {
    const gateway = makeMockGateway("not valid json at all");
    const fragment = makeFragment("process-payment", [
      "the billing system processes the charge via Stripe",
      "the user submits payment via the payment gateway",
    ]);
    const result = await classifyFeature(fragment, gateway);
    // Keyword fallback: "billing system" + "stripe" → Critical
    expect(result.tier).toBe("Critical");
    expect(result.matchedKeywords.length).toBeGreaterThan(0);
  });

  it("falls back to keyword classifier when offline=true (gateway is NOT called)", async () => {
    const gateway = makeMockGateway('{"tier":"Routine","confidence":0.9,"reasons":["UI only"]}');
    const fragment = makeFragment("process-payment", [
      "the billing system processes the charge via Stripe",
      "the user submits payment via the payment gateway",
    ]);
    const result = await classifyFeature(fragment, gateway, { offline: true });
    // Keyword fallback should classify payment as Critical
    expect(result.tier).toBe("Critical");
    expect(gateway.chat).not.toHaveBeenCalled();
  });

  it("falls back to keyword classifier when LLM confidence < 0.3", async () => {
    const gateway = makeMockGateway(
      '{"tier":"Routine","confidence":0.1,"reasons":["uncertain"]}',
    );
    const fragment = makeFragment("process-payment", [
      "the billing system processes the charge via Stripe",
      "the user submits payment via the payment gateway",
    ]);
    const result = await classifyFeature(fragment, gateway);
    // Low confidence → keyword fallback → Critical (billing system + stripe matches)
    expect(result.tier).toBe("Critical");
  });

  it("classifies ai-prediction-with-explainability as Important or Critical when LLM is used (not Routine)", async () => {
    const gateway = makeMockGateway(
      '{"tier":"Important","confidence":0.85,"reasons":["ML model predictions in a data pipeline"]}',
    );
    const fragment = makeFragment("ai-prediction-with-explainability", [
      "the system displays the AI model's prediction confidence score",
      "the user sees an explainability report for the model output",
    ]);
    const result = await classifyFeature(fragment, gateway);
    expect(result.tier).not.toBe("Routine");
    expect(["Critical", "Important"]).toContain(result.tier);
  });

  it("keyword path classifies ai-prediction-with-explainability as Routine (demonstrating the bug LLM fixes)", () => {
    // "displays" contains keyword "display" → Routine tier
    const fragment = makeFragment("ai-prediction-with-explainability", [
      "the system displays the AI model's prediction confidence score",
      "the user sees an explainability report for the model output",
    ]);
    const result = classifyFragment(fragment);
    expect(result.tier).toBe("Routine");
  });

  it("uses keyword classifier when no gateway is provided", async () => {
    const fragment = makeFragment("process-payment", [
      "the billing system processes the charge via Stripe",
      "the user submits payment via the payment gateway",
    ]);
    const result = await classifyFeature(fragment);
    expect(result.tier).toBe("Critical");
  });

  it("falls back to keyword when LLM throws a network error", async () => {
    const gateway: LLMGateway = {
      chat: vi.fn().mockRejectedValue(new Error("Network timeout")),
      isAvailable: vi.fn().mockResolvedValue(true),
      estimateCost: vi.fn().mockReturnValue({
        estimatedInputTokens: 0,
        estimatedOutputTokens: 0,
        estimatedCostUsd: 0,
      }),
      getProvider: vi.fn().mockReturnValue("anthropic" as const),
      getTotalSpend: vi.fn().mockReturnValue(0),
    };
    const fragment = makeFragment("process-payment", [
      "the billing system processes the charge via Stripe",
      "the user submits payment via the payment gateway",
    ]);
    const result = await classifyFeature(fragment, gateway);
    expect(result.tier).toBe("Critical");
  });

  it("strips JSON markdown code fences from LLM response", async () => {
    const gateway = makeMockGateway(
      '```json\n{"tier":"Important","confidence":0.8,"reasons":["data pipeline"]}\n```',
    );
    const fragment = makeFragment("data-pipeline", [
      "the system processes daily ETL jobs",
    ]);
    const result = await classifyFeature(fragment, gateway);
    expect(result.tier).toBe("Important");
  });

  it("falls back to keyword when gateway is unavailable", async () => {
    const gateway = makeMockGateway(
      '{"tier":"Routine","confidence":0.9,"reasons":["irrelevant"]}',
      false, // isAvailable = false
    );
    const fragment = makeFragment("process-payment", [
      "the billing system processes the charge via Stripe",
      "the user submits payment via the payment gateway",
    ]);
    const result = await classifyFeature(fragment, gateway);
    // gateway unavailable → keyword fallback → Critical
    expect(result.tier).toBe("Critical");
    expect(gateway.chat).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// isHigherRisk
// ---------------------------------------------------------------------------

describe("isHigherRisk", () => {
  it("returns true when Critical is compared against Standard", () => {
    expect(isHigherRisk("Critical", "Standard")).toBe(true);
  });

  it("returns false when Routine is compared against Important", () => {
    expect(isHigherRisk("Routine", "Important")).toBe(false);
  });

  it("returns false for equal tiers", () => {
    expect(isHigherRisk("Standard", "Standard")).toBe(false);
  });

  it("returns true for Important over Routine", () => {
    expect(isHigherRisk("Important", "Routine")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// TIER_ORDER
// ---------------------------------------------------------------------------

describe("TIER_ORDER", () => {
  it("has Critical as the first element (highest risk)", () => {
    expect(TIER_ORDER[0]).toBe("Critical");
  });

  it("has Routine as the last element (lowest risk)", () => {
    expect(TIER_ORDER[TIER_ORDER.length - 1]).toBe("Routine");
  });

  it("contains all four tiers", () => {
    expect(TIER_ORDER).toContain("Critical");
    expect(TIER_ORDER).toContain("Important");
    expect(TIER_ORDER).toContain("Standard");
    expect(TIER_ORDER).toContain("Routine");
  });
});
