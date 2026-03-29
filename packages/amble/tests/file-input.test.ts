import { describe, it, expect } from "vitest";
import { extractFeaturesFromText } from "../src/core/generate/file-extractor.js";
import type { LLMGateway, LLMProvider } from "../src/core/interfaces/index.js";

function createMockGateway(response: string): LLMGateway {
  return {
    async chat() {
      return { content: response, model: "mock", usage: { inputTokens: 100, outputTokens: 200 } };
    },
    estimateCost() {
      return { estimatedInputTokens: 100, estimatedOutputTokens: 200, estimatedCostUsd: 0.001 };
    },
    async isAvailable() { return true; },
    getProvider() { return "anthropic" as LLMProvider; },
    getTotalSpend() { return 0; },
  };
}

const VALID_EXTRACTION = JSON.stringify({
  features: [
    { name: "user-authentication", intent: "Users can log in with email and password" },
    { name: "payment-processing", intent: "Process payments via Stripe with refund support" },
    { name: "email-notifications", intent: "Send transactional emails on key events" },
  ],
});

describe("file feature extractor", () => {
  it("extracts features from LLM response", async () => {
    const gw = createMockGateway(VALID_EXTRACTION);
    const result = await extractFeaturesFromText("Some requirements document content", gw);

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.features).toHaveLength(3);
    expect(result.features[0]?.name).toBe("user-authentication");
    expect(result.features[0]?.intent).toContain("log in");
  });

  it("handles LLM returning JSON in code fences", async () => {
    const fenced = "```json\n" + VALID_EXTRACTION + "\n```";
    const gw = createMockGateway(fenced);
    const result = await extractFeaturesFromText("doc content", gw);

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.features.length).toBeGreaterThan(0);
  });

  it("returns error when LLM returns invalid JSON", async () => {
    const gw = createMockGateway("This is not JSON at all");
    const result = await extractFeaturesFromText("doc content", gw);

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("parse");
  });

  it("returns error when LLM returns empty features", async () => {
    const gw = createMockGateway(JSON.stringify({ features: [] }));
    const result = await extractFeaturesFromText("doc content", gw);

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("No features");
  });

  it("handles LLM gateway error gracefully", async () => {
    const gw: LLMGateway = {
      async chat() { throw new Error("Connection refused"); },
      estimateCost() { return { estimatedInputTokens: 0, estimatedOutputTokens: 0, estimatedCostUsd: 0 }; },
      async isAvailable() { return false; },
      getProvider() { return "anthropic" as LLMProvider; },
      getTotalSpend() { return 0; },
    };
    const result = await extractFeaturesFromText("doc content", gw);

    expect(result.success).toBe(false);
  });

  it("validates feature names are slugified", async () => {
    const response = JSON.stringify({
      features: [
        { name: "user-auth", intent: "Login" },
        { name: "INVALID NAME!", intent: "Something" },
      ],
    });
    const gw = createMockGateway(response);
    const result = await extractFeaturesFromText("doc", gw);

    expect(result.success).toBe(true);
    if (!result.success) return;
    // Invalid names should be auto-slugified
    expect(result.features.every((f) => /^[a-z][a-z0-9-]*$/.test(f.name))).toBe(true);
  });

  it("handles empty document text", async () => {
    const gw = createMockGateway(VALID_EXTRACTION);
    const result = await extractFeaturesFromText("", gw);

    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("empty");
  });

  it("truncates very large documents instead of crashing", async () => {
    // 800K chars = ~200K tokens, would exceed LLM limit
    const hugeDoc = "Feature requirement: ".repeat(40000) + "\nUser login with email and password.";
    const gw = createMockGateway(VALID_EXTRACTION);
    const result = await extractFeaturesFromText(hugeDoc, gw);

    // Should succeed (truncated, not rejected)
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.features.length).toBeGreaterThan(0);
  });

  it("does not truncate normal-sized documents", async () => {
    const normalDoc = "Requirements:\n" + "- Feature ABC\n".repeat(100);
    let sentContent = "";
    const gw: LLMGateway = {
      async chat(messages) {
        sentContent = messages.find((m) => m.role === "user")?.content ?? "";
        return { content: VALID_EXTRACTION, model: "mock", usage: { inputTokens: 100, outputTokens: 200 } };
      },
      estimateCost() { return { estimatedInputTokens: 100, estimatedOutputTokens: 200, estimatedCostUsd: 0.001 }; },
      async isAvailable() { return true; },
      getProvider() { return "anthropic" as LLMProvider; },
      getTotalSpend() { return 0; },
    };

    await extractFeaturesFromText(normalDoc, gw);
    // Should NOT contain truncation marker
    expect(sentContent).not.toContain("[... document truncated");
  });
});
