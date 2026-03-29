import { describe, it, expect, vi } from "vitest";
import {
  runWithRetry,
  detectConsecutiveFailures,
  estimateBatchCost,
  type BatchResult,
  type BatchFeature,
} from "../src/core/generate/batch-resilience.js";
import type { LLMGateway, LLMProvider, LLMMessage, LLMResponse } from "../src/core/interfaces/index.js";

// --- Helpers ---

function createCountingGateway(responses: Array<{ success: boolean; content?: string; error?: string }>): {
  gateway: LLMGateway;
  callCount: () => number;
} {
  let calls = 0;
  const gateway: LLMGateway = {
    async chat() {
      const resp = responses[calls];
      calls++;
      if (!resp || !resp.success) {
        throw new Error(resp?.error ?? "LLM error");
      }
      return {
        content: resp.content ?? "Feature: Test\n  Scenario: S\n    Given x",
        model: "mock",
        usage: { inputTokens: 100, outputTokens: 200 },
      };
    },
    estimateCost() {
      return { estimatedInputTokens: 500, estimatedOutputTokens: 1000, estimatedCostUsd: 0.01 };
    },
    async isAvailable() { return true; },
    getProvider() { return "anthropic" as LLMProvider; },
    getTotalSpend() { return 0; },
  };
  return { gateway, callCount: () => calls };
}

// --- Retry tests ---

describe("runWithRetry", () => {
  it("succeeds on first attempt when no error", async () => {
    const { gateway, callCount } = createCountingGateway([
      { success: true, content: "ok" },
    ]);
    const fn = async () => gateway.chat([{ role: "user", content: "test" }]);
    const result = await runWithRetry(fn, 2);

    expect(result.success).toBe(true);
    if (result.success) expect(result.value.content).toBe("ok");
    expect(callCount()).toBe(1);
  });

  it("retries on failure and succeeds on second attempt", async () => {
    const { gateway, callCount } = createCountingGateway([
      { success: false, error: "rate limit" },
      { success: true, content: "ok on retry" },
    ]);
    let attempt = 0;
    const fn = async () => {
      attempt++;
      return gateway.chat([{ role: "user", content: "test" }]);
    };
    const result = await runWithRetry(fn, 2, 10); // 10ms delay for fast tests

    expect(result.success).toBe(true);
    if (result.success) expect(result.value.content).toBe("ok on retry");
    expect(callCount()).toBe(2);
  });

  it("exhausts retries and returns error", async () => {
    const { gateway, callCount } = createCountingGateway([
      { success: false, error: "fail 1" },
      { success: false, error: "fail 2" },
      { success: false, error: "fail 3" },
    ]);
    const fn = async () => gateway.chat([{ role: "user", content: "test" }]);
    const result = await runWithRetry(fn, 2, 10);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("fail 3");
    expect(callCount()).toBe(3); // 1 original + 2 retries
  });

  it("does not retry on budget exceeded error", async () => {
    const { gateway, callCount } = createCountingGateway([
      { success: false, error: "Budget exceeded: spent $5.00" },
    ]);
    const fn = async () => gateway.chat([{ role: "user", content: "test" }]);
    const result = await runWithRetry(fn, 2, 10);

    expect(result.success).toBe(false);
    expect(callCount()).toBe(1); // No retries for budget errors
  });
});

// --- Consecutive failure detection ---

describe("detectConsecutiveFailures", () => {
  it("returns false when no failures", () => {
    const results: BatchResult[] = [
      { featureName: "a", success: true },
      { featureName: "b", success: true },
    ];
    expect(detectConsecutiveFailures(results, 3)).toBe(false);
  });

  it("returns true when consecutive failures reach threshold", () => {
    const results: BatchResult[] = [
      { featureName: "a", success: true },
      { featureName: "b", success: false, error: "fail" },
      { featureName: "c", success: false, error: "fail" },
      { featureName: "d", success: false, error: "fail" },
    ];
    expect(detectConsecutiveFailures(results, 3)).toBe(true);
  });

  it("resets counter on success", () => {
    const results: BatchResult[] = [
      { featureName: "a", success: false, error: "fail" },
      { featureName: "b", success: false, error: "fail" },
      { featureName: "c", success: true },
      { featureName: "d", success: false, error: "fail" },
    ];
    expect(detectConsecutiveFailures(results, 3)).toBe(false);
  });

  it("returns false for empty results", () => {
    expect(detectConsecutiveFailures([], 3)).toBe(false);
  });
});

// --- Batch cost estimation ---

describe("estimateBatchCost", () => {
  it("estimates total cost for batch", () => {
    const features: BatchFeature[] = [
      { name: "a", intent: "Feature A description" },
      { name: "b", intent: "Feature B description" },
      { name: "c", intent: "Feature C description" },
    ];
    const { gateway } = createCountingGateway([]);
    const estimate = estimateBatchCost(features, gateway);

    expect(estimate.featureCount).toBe(3);
    expect(estimate.totalEstimatedCostUsd).toBeGreaterThan(0);
    expect(estimate.perFeatureCostUsd).toBeGreaterThan(0);
  });

  it("returns zero for empty batch", () => {
    const { gateway } = createCountingGateway([]);
    const estimate = estimateBatchCost([], gateway);

    expect(estimate.featureCount).toBe(0);
    expect(estimate.totalEstimatedCostUsd).toBe(0);
  });

  it("warns when batch exceeds budget", () => {
    const features: BatchFeature[] = Array.from({ length: 50 }, (_, i) => ({
      name: `feature-${i}`,
      intent: "A very long feature description ".repeat(100),
    }));
    const { gateway } = createCountingGateway([]);
    const estimate = estimateBatchCost(features, gateway, 0.10);

    expect(estimate.exceedsBudget).toBe(true);
  });

  it("does not warn when within budget", () => {
    const features: BatchFeature[] = [
      { name: "a", intent: "Small feature" },
    ];
    const { gateway } = createCountingGateway([]);
    const estimate = estimateBatchCost(features, gateway, 100);

    expect(estimate.exceedsBudget).toBe(false);
  });
});
