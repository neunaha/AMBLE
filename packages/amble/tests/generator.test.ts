import { describe, it, expect } from "vitest";
import { generateSpec } from "../src/core/generate/generator.js";
import { buildPrompt } from "../src/core/generate/prompts.js";
import type { GenerationContext, LLMGateway, LLMMessage, LLMProvider } from "../src/core/interfaces/index.js";

const VALID_GHERKIN = `Feature: User Login
  Users can authenticate with email and password

  Scenario: Valid login with correct credentials
    Given a registered user with email "test@example.com"
    When the user submits correct credentials
    Then a session token is returned valid for 24 hours

  Scenario Outline: Failed login attempts
    Given a registered user with email "<email>"
    When the user submits password "<password>"
    Then an error message "<message>" is shown

    Examples:
      | email            | password | message          |
      | test@example.com | wrong    | Invalid password |
      | unknown@test.com | any      | User not found   |
`;

const CODE_FENCED_GHERKIN = "```gherkin\n" + VALID_GHERKIN + "\n```";

function createMockGateway(response: string): LLMGateway {
  let callCount = 0;
  return {
    async chat() {
      callCount++;
      return {
        content: response,
        model: "mock-model",
        usage: { inputTokens: 100, outputTokens: 200 },
      };
    },
    estimateCost() {
      return { estimatedInputTokens: 100, estimatedOutputTokens: 200, estimatedCostUsd: 0.001 };
    },
    async isAvailable() { return true; },
    getProvider() { return "anthropic" as LLMProvider; },
    getTotalSpend() { return 0; },
  };
}

function createFailingGateway(errorMsg: string): LLMGateway {
  return {
    async chat() { throw new Error(errorMsg); },
    estimateCost() { return { estimatedInputTokens: 0, estimatedOutputTokens: 0, estimatedCostUsd: 0 }; },
    async isAvailable() { return false; },
    getProvider() { return "anthropic" as LLMProvider; },
    getTotalSpend() { return 0; },
  };
}

// --- Prompt Builder ---

describe("prompt builder", () => {
  it("builds prompt with system and user messages", () => {
    const ctx: GenerationContext = { userIntent: "Users can log in with email and password" };
    const messages = buildPrompt(ctx);

    expect(messages.length).toBe(2);
    expect(messages[0]?.role).toBe("system");
    expect(messages[1]?.role).toBe("user");
  });

  it("system prompt contains AMBLE Gherkin Principles", () => {
    const ctx: GenerationContext = { userIntent: "anything" };
    const messages = buildPrompt(ctx);
    const system = messages.find((m) => m.role === "system");

    expect(system?.content).toContain("AMBLE");
    expect(system?.content).toContain("Gherkin");
    expect(system?.content).toContain("Scenario Outline");
    expect(system?.content).toContain("domain language");
    expect(system?.content).toContain("edge cases");
  });

  it("user message contains the intent", () => {
    const intent = "Payment checkout with Stripe integration";
    const ctx: GenerationContext = { userIntent: intent };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).toContain(intent);
  });

  it("includes feature name when provided", () => {
    const ctx: GenerationContext = { userIntent: "Login", featureName: "auth-login" };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).toContain("auth-login");
  });

  it("includes project context when provided", () => {
    const ctx: GenerationContext = { userIntent: "Login", projectContext: "E-commerce platform using Stripe" };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).toContain("E-commerce");
  });

  it("includes learned patterns when provided", () => {
    const ctx: GenerationContext = {
      userIntent: "Payment",
      learnedPatterns: [
        { domain: "payment", pattern: "Always check for concurrency edge cases", confidence: 0.9, source: "sie" },
        { domain: "auth", pattern: "Include rate limiting scenarios", confidence: 0.8, source: "manual" },
      ],
    };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).toContain("concurrency");
    expect(user?.content).toContain("rate limiting");
  });

  it("includes domain templates when provided", () => {
    const ctx: GenerationContext = {
      userIntent: "API endpoint",
      domainTemplates: [
        { name: "web-api", categories: ["auth", "rate-limiting", "error-handling"], description: "Standard web API" },
      ],
    };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).toContain("rate-limiting");
  });

  it("handles minimal context (intent only)", () => {
    const ctx: GenerationContext = { userIntent: "Simple feature" };
    const messages = buildPrompt(ctx);
    expect(messages.length).toBe(2);
    // Should not crash with missing optional fields
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).toContain("Simple feature");
  });

  it("includes existingGraph feature names when provided", () => {
    const ctx: GenerationContext = {
      userIntent: "New payment feature",
      existingGraph: [
        {
          schema_version: 1,
          amble_version: "0.1.0",
          feature: "auth-login",
          nodes: [
            { id: "f1", type: "feature", name: "User Authentication" },
            { id: "e1", type: "entity", name: "session token", references: ["s1"] },
          ],
          edges: [],
          cross_refs: [],
        },
        {
          schema_version: 1,
          amble_version: "0.1.0",
          feature: "user-registration",
          nodes: [
            { id: "f2", type: "feature", name: "User Registration" },
          ],
          edges: [],
          cross_refs: [],
        },
      ],
    };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    // Existing graph context should be in the prompt
    expect(user?.content).toContain("auth-login");
    expect(user?.content).toContain("user-registration");
  });

  it("includes key entity names from existingGraph", () => {
    const ctx: GenerationContext = {
      userIntent: "Checkout flow",
      existingGraph: [
        {
          schema_version: 1,
          amble_version: "0.1.0",
          feature: "auth-login",
          nodes: [
            { id: "f1", type: "feature", name: "User Auth" },
            { id: "e1", type: "entity", name: "session token", references: ["s1"] },
            { id: "e2", type: "entity", name: "user account", references: ["s1"] },
          ],
          edges: [],
          cross_refs: [],
        },
      ],
    };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).toContain("session token");
  });

  it("does not add existingGraph section when existingGraph is empty", () => {
    const ctx: GenerationContext = { userIntent: "New feature", existingGraph: [] };
    const messages = buildPrompt(ctx);
    const user = messages.find((m) => m.role === "user");
    expect(user?.content).not.toContain("Existing specification graph");
  });
});

// --- Spec Generator ---

describe("spec generator", () => {
  it("generates valid spec from clean Gherkin response", async () => {
    const gw = createMockGateway(VALID_GHERKIN);
    const ctx: GenerationContext = { userIntent: "User login", featureName: "auth-login" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.feature.name).toBe("User Login");
    expect(result.feature.type).toBe("feature");
    expect(result.scenarios.length).toBeGreaterThan(0);
    expect(result.steps.length).toBeGreaterThan(0);
    expect(result.gherkinSource).toContain("Feature:");
  });

  it("strips code fences from LLM response", async () => {
    const gw = createMockGateway(CODE_FENCED_GHERKIN);
    const ctx: GenerationContext = { userIntent: "Login", featureName: "test" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.gherkinSource).not.toContain("```");
    expect(result.feature.name).toBe("User Login");
  });

  it("extracts entities from generated spec", async () => {
    const gw = createMockGateway(VALID_GHERKIN);
    const ctx: GenerationContext = { userIntent: "Login", featureName: "test" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.entities.length).toBeGreaterThan(0);
    expect(result.entities.every((e) => e.type === "entity")).toBe(true);
  });

  it("returns error when LLM produces invalid Gherkin", async () => {
    const gw = createMockGateway("This is absolutely not Gherkin syntax at all");
    const ctx: GenerationContext = { userIntent: "Something", featureName: "broken" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("invalid Gherkin");
  });

  it("returns error when LLM returns empty string", async () => {
    const gw = createMockGateway("");
    const ctx: GenerationContext = { userIntent: "Something", featureName: "empty" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(false);
  });

  it("returns error when LLM returns only whitespace", async () => {
    const gw = createMockGateway("   \n\n   ");
    const ctx: GenerationContext = { userIntent: "Something", featureName: "whitespace" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(false);
  });

  it("returns error when LLM returns only code fences with nothing inside", async () => {
    const gw = createMockGateway("```gherkin\n\n```");
    const ctx: GenerationContext = { userIntent: "Something", featureName: "empty-fence" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(false);
  });

  it("handles LLM gateway connection error gracefully", async () => {
    const gw = createFailingGateway("ECONNREFUSED: Connection refused");
    const ctx: GenerationContext = { userIntent: "Login", featureName: "error" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("ECONNREFUSED");
  });

  it("handles LLM gateway timeout gracefully", async () => {
    const gw = createFailingGateway("Request timed out after 30000ms");
    const ctx: GenerationContext = { userIntent: "Login", featureName: "timeout" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("timed out");
  });

  it("handles LLM gateway rate limit error gracefully", async () => {
    const gw = createFailingGateway("429: Rate limit exceeded");
    const ctx: GenerationContext = { userIntent: "Login", featureName: "rate-limit" };

    const result = await generateSpec(ctx, gw);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("429");
  });

  it("handles non-Error throw gracefully", async () => {
    const gw: LLMGateway = {
      async chat() { throw "string error"; }, // eslint-disable-line no-throw-literal
      estimateCost() { return { estimatedInputTokens: 0, estimatedOutputTokens: 0, estimatedCostUsd: 0 }; },
      async isAvailable() { return false; },
      getProvider() { return "anthropic" as LLMProvider; },
      getTotalSpend() { return 0; },
    };

    const result = await generateSpec({ userIntent: "test", featureName: "x" }, gw);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error).toContain("Unknown");
  });
});
