/**
 * Governance classifier tests — classifyFragment, classifyAll, isHigherRisk, TIER_ORDER.
 */

import { describe, it, expect } from "vitest";
import { classifyFragment, classifyAll } from "../src/core/govern/classifier.js";
import { isHigherRisk, TIER_ORDER } from "../src/core/govern/rules.js";
import { logger } from "../src/utils/logger.js";
import type { SpecFragment } from "../src/core/interfaces/index.js";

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

// classifyFeature tests removed — ADR-023: LLM classifier path retired, now uses claude -p subprocess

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
