/**
 * Batch Resilience — retry, fallback, consecutive failure detection, cost estimation.
 *
 * Mitigates:
 * 1. LLM returns invalid Gherkin → retry with backoff
 * 2. LLM rate limit/timeout → retry with exponential backoff
 * 3. Connection drops mid-batch → detect consecutive failures, switch to offline
 * 4. Budget exceeded → generate remaining as offline templates
 * 5. Batch cost estimation → warn before starting if likely to exceed budget
 */

import type { LLMGateway, LLMResponse } from "../interfaces/index.js";

// --- Types ---

export interface BatchFeature {
  readonly name: string;
  readonly intent: string;
}

export interface BatchResult {
  readonly featureName: string;
  readonly success: boolean;
  readonly error?: string;
  readonly fallbackUsed?: boolean;
}

export interface RetrySuccess<T> {
  readonly success: true;
  readonly value: T;
  readonly attempts: number;
}

export interface RetryFailure {
  readonly success: false;
  readonly error: string;
  readonly attempts: number;
}

export type RetryResult<T> = RetrySuccess<T> | RetryFailure;

export interface BatchCostEstimate {
  readonly featureCount: number;
  readonly totalEstimatedCostUsd: number;
  readonly perFeatureCostUsd: number;
  readonly exceedsBudget: boolean;
  readonly budgetLimit?: number;
}

// --- Non-retryable errors ---

const NON_RETRYABLE_PATTERNS = [
  /budget exceeded/i,
  /invalid api key/i,
  /authentication/i,
  /unauthorized/i,
  /forbidden/i,
];

function isRetryable(error: string): boolean {
  return !NON_RETRYABLE_PATTERNS.some((p) => p.test(error));
}

// --- Retry with exponential backoff ---

export async function runWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 2,
  baseDelayMs: number = 2000,
): Promise<RetryResult<T>> {
  let lastError = "";

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const value = await fn();
      return { success: true, value, attempts: attempt + 1 };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);

      // Don't retry non-retryable errors
      if (!isRetryable(lastError)) {
        return { success: false, error: lastError, attempts: attempt + 1 };
      }

      // Wait before retry (exponential backoff)
      if (attempt < maxRetries) {
        const delay = baseDelayMs * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  return { success: false, error: lastError, attempts: maxRetries + 1 };
}

// --- Consecutive failure detection ---

export function detectConsecutiveFailures(
  results: readonly BatchResult[],
  threshold: number,
): boolean {
  let consecutive = 0;

  for (const r of results) {
    if (!r.success) {
      consecutive++;
      if (consecutive >= threshold) return true;
    } else {
      consecutive = 0;
    }
  }

  return false;
}

// --- Batch cost estimation ---

export function estimateBatchCost(
  features: readonly BatchFeature[],
  gateway: LLMGateway,
  budgetLimit?: number,
): BatchCostEstimate {
  if (features.length === 0) {
    return {
      featureCount: 0,
      totalEstimatedCostUsd: 0,
      perFeatureCostUsd: 0,
      exceedsBudget: false,
      budgetLimit,
    };
  }

  let totalCost = 0;
  for (const feature of features) {
    const estimate = gateway.estimateCost([
      { role: "system", content: "system prompt placeholder (~500 tokens)" },
      { role: "user", content: feature.intent },
    ]);
    totalCost += estimate.estimatedCostUsd;
  }

  return {
    featureCount: features.length,
    totalEstimatedCostUsd: totalCost,
    perFeatureCostUsd: totalCost / features.length,
    exceedsBudget: budgetLimit !== undefined && totalCost > budgetLimit,
    budgetLimit,
  };
}
