/**
 * Review engine + linker tests.
 * Uses inline LLMGateway mocks and real on-disk fragments for linker tests.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { reviewFile } from "../src/core/review/engine.js";
import { linkFileToSpec } from "../src/core/review/linker.js";
import type { LLMGateway, LLMResponse, LLMCostEstimate } from "../src/core/interfaces/index.js";
import type { LLMProvider } from "../src/core/interfaces/llm-gateway.js";
import type { SpecFragment } from "../src/core/interfaces/index.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMockGateway(responseContent: string): LLMGateway {
  return {
    async chat(): Promise<LLMResponse> {
      return {
        content: responseContent,
        model: "mock",
        usage: { inputTokens: 100, outputTokens: 50 },
      };
    },
    estimateCost(): LLMCostEstimate {
      return {
        estimatedInputTokens: 100,
        estimatedOutputTokens: 200,
        estimatedCostUsd: 0.0042,
      };
    },
    async isAvailable(): Promise<boolean> { return true; },
    getProvider(): LLMProvider { return "anthropic"; },
    getTotalSpend(): number { return 0; },
  };
}

function makeMinimalFragment(featureName: string): SpecFragment {
  return {
    schema_version: 1,
    amble_version: "0.1.0",
    feature: featureName,
    nodes: [
      { id: "f1", type: "feature", name: featureName },
      {
        id: "sc1",
        type: "scenario",
        name: "Happy path",
        featureId: "f1",
      },
      {
        id: "step1",
        type: "step",
        keyword: "When" as const,
        text: "the user performs an action",
        scenarioId: "sc1",
      },
      {
        id: "c1",
        type: "constraint",
        name: "Must validate input",
        rule: "Input must not be empty",
        appliesTo: ["sc1"],
      },
    ],
    edges: [],
    cross_refs: [],
  };
}

function writeFragmentToDisk(specsDir: string, featureName: string, fragment: SpecFragment): void {
  const dir = join(specsDir, featureName, ".amble");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "fragment.json"), JSON.stringify(fragment, null, 2), "utf-8");
}

function writeIndexToDisk(specsDir: string, featureNames: string[]): void {
  const ambleDir = join(specsDir, ".amble");
  mkdirSync(ambleDir, { recursive: true });
  const index = {
    schema_version: 1,
    features: featureNames,
    updatedAt: new Date().toISOString(),
  };
  writeFileSync(join(ambleDir, "index.json"), JSON.stringify(index, null, 2), "utf-8");
}

// ---------------------------------------------------------------------------
// reviewFile — offline mode
// ---------------------------------------------------------------------------

describe("reviewFile — offline mode", () => {
  it("returns a mock ReviewResult with correct structure", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile("/some/fake/file.ts", gw, { offline: true });

    expect(result.file).toBe("/some/fake/file.ts");
    expect(result.tier).toBe("Standard");
    expect(Array.isArray(result.issues)).toBe(true);
    expect(Array.isArray(result.suggestions)).toBe(true);
  });

  it("always passes in offline mode", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile("/some/fake.ts", gw, { offline: true });
    expect(result.passed).toBe(true);
  });

  it("offline issue has severity low and category offline", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile("/some/fake.ts", gw, { offline: true });
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.issues[0]!.severity).toBe("low");
    expect(result.issues[0]!.category).toBe("offline");
  });

  it("includes a hint suggestion to run online", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile("/some/fake.ts", gw, { offline: true });
    expect(result.suggestions.some((s) => s.toLowerCase().includes("online"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// reviewFile — dry-run mode
// ---------------------------------------------------------------------------

describe("reviewFile — dry-run mode", () => {
  let testDir: string;
  let testFile: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-review-test-"));
    testFile = join(testDir, "sample.ts");
    writeFileSync(testFile, "export const x = 1;\n", "utf-8");
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("returns cost estimate in suggestions", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile(testFile, gw, { dryRun: true });

    expect(result.passed).toBe(true);
    expect(result.issues).toHaveLength(0);
    expect(result.suggestions.length).toBeGreaterThan(0);
    expect(result.suggestions[0]).toContain("dry-run");
    expect(result.suggestions[0]).toContain("$");
  });

  it("dry-run result includes the resolved tier", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile(testFile, gw, { dryRun: true });
    expect(result.suggestions[0]).toContain("Tier:");
  });

  it("dry-run result includes estimated input token count", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile(testFile, gw, { dryRun: true });
    expect(result.suggestions[0]).toContain("tokens");
  });
});

// ---------------------------------------------------------------------------
// reviewFile — file errors
// ---------------------------------------------------------------------------

describe("reviewFile — file not found", () => {
  it("returns high severity file-error issue when file cannot be read", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile("/nonexistent/path/file.ts", gw);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.issues[0]!.severity).toBe("high");
    expect(result.issues[0]!.category).toBe("file-error");
  });

  it("passed is false when file cannot be read", async () => {
    const gw = makeMockGateway("");
    const result = await reviewFile("/nonexistent/path/file.ts", gw);
    expect(result.passed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// reviewFile — issue severity + passed flag
// ---------------------------------------------------------------------------

describe("reviewFile — issue severity and passed flag", () => {
  let testDir: string;
  let testFile: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-review-sev-"));
    testFile = join(testDir, "auth.ts");
    writeFileSync(testFile, "export function doAuth() {}\n", "utf-8");
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("passed is false when LLM returns a critical severity issue", async () => {
    const response = JSON.stringify({
      issues: [{ severity: "critical", category: "security", description: "SQL injection risk" }],
      suggestions: [],
    });
    const gw = makeMockGateway(response);
    const result = await reviewFile(testFile, gw);
    expect(result.passed).toBe(false);
    expect(result.issues[0]!.severity).toBe("critical");
  });

  it("passed is false when LLM returns a high severity issue", async () => {
    const response = JSON.stringify({
      issues: [{ severity: "high", category: "logic-error", description: "Off-by-one in loop" }],
      suggestions: [],
    });
    const gw = makeMockGateway(response);
    const result = await reviewFile(testFile, gw);
    expect(result.passed).toBe(false);
  });

  it("passed is true when only medium severity issues found", async () => {
    const response = JSON.stringify({
      issues: [{ severity: "medium", category: "best-practice", description: "Missing JSDoc" }],
      suggestions: [],
    });
    const gw = makeMockGateway(response);
    const result = await reviewFile(testFile, gw);
    expect(result.passed).toBe(true);
  });

  it("passed is true when only low severity issues found", async () => {
    const response = JSON.stringify({
      issues: [{ severity: "low", category: "best-practice", description: "Naming convention" }],
      suggestions: [],
    });
    const gw = makeMockGateway(response);
    const result = await reviewFile(testFile, gw);
    expect(result.passed).toBe(true);
  });

  it("passed is true when no issues found", async () => {
    const response = JSON.stringify({ issues: [], suggestions: ["Looks great!"] });
    const gw = makeMockGateway(response);
    const result = await reviewFile(testFile, gw);
    expect(result.passed).toBe(true);
    expect(result.suggestions).toContain("Looks great!");
  });
});

// ---------------------------------------------------------------------------
// reviewFile — LLM response parsing
// ---------------------------------------------------------------------------

describe("reviewFile — LLM response parsing", () => {
  let testDir: string;
  let testFile: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-review-parse-"));
    testFile = join(testDir, "util.ts");
    writeFileSync(testFile, "const x = 42;\n", "utf-8");
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("handles non-JSON LLM response gracefully (returns empty issues)", async () => {
    const gw = makeMockGateway("Sorry, I cannot review this code.");
    const result = await reviewFile(testFile, gw);
    expect(result.issues).toHaveLength(0);
    expect(result.passed).toBe(true);
  });

  it("extracts JSON from response wrapped in markdown code fences", async () => {
    const json = JSON.stringify({
      issues: [{ severity: "medium", category: "best-practice", description: "Magic number" }],
      suggestions: ["Use named constant"],
    });
    const gw = makeMockGateway(`Here is my review:\n\`\`\`json\n${json}\n\`\`\``);
    const result = await reviewFile(testFile, gw);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]!.category).toBe("best-practice");
    expect(result.suggestions).toContain("Use named constant");
  });

  it("defaults severity to low for unknown severity values", async () => {
    const response = JSON.stringify({
      issues: [{ severity: "unknown-level", category: "other", description: "Something" }],
      suggestions: [],
    });
    const gw = makeMockGateway(response);
    const result = await reviewFile(testFile, gw);
    expect(result.issues[0]!.severity).toBe("low");
  });

  it("preserves line number from LLM response when present", async () => {
    const response = JSON.stringify({
      issues: [{ severity: "low", category: "style", description: "Long line", line: 42 }],
      suggestions: [],
    });
    const gw = makeMockGateway(response);
    const result = await reviewFile(testFile, gw);
    expect(result.issues[0]!.line).toBe(42);
  });

  it("file path is preserved in result", async () => {
    const gw = makeMockGateway('{"issues":[],"suggestions":[]}');
    const result = await reviewFile(testFile, gw);
    expect(result.file).toBe(testFile);
  });
});

// ---------------------------------------------------------------------------
// linkFileToSpec — no match cases
// ---------------------------------------------------------------------------

describe("linkFileToSpec — no match", () => {
  let testDir: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-linker-test-"));
    specsDir = join(testDir, "specs");
    mkdirSync(specsDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("returns null when specsDir has no features (empty index)", async () => {
    const result = await linkFileToSpec("/some/auth-service.ts", specsDir);
    expect(result).toBeNull();
  });

  it("returns null when index exists but no feature name matches the slug", async () => {
    const fragment = makeMinimalFragment("payment-processing");
    writeFragmentToDisk(specsDir, "payment-processing", fragment);
    writeIndexToDisk(specsDir, ["payment-processing"]);

    const result = await linkFileToSpec("/code/auth-service.ts", specsDir);
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// linkFileToSpec — match cases
// ---------------------------------------------------------------------------

describe("linkFileToSpec — match", () => {
  let testDir: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-linker-match-"));
    specsDir = join(testDir, "specs");
    mkdirSync(specsDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("returns fragment when file basename slug matches feature name exactly", async () => {
    const fragment = makeMinimalFragment("auth-service");
    writeFragmentToDisk(specsDir, "auth-service", fragment);
    writeIndexToDisk(specsDir, ["auth-service"]);

    const result = await linkFileToSpec("/code/auth-service.ts", specsDir);
    expect(result).not.toBeNull();
    expect(result!.feature).toBe("auth-service");
    expect(result!.fragment.feature).toBe("auth-service");
  });

  it("converts PascalCase filename to kebab-case slug for matching", async () => {
    const fragment = makeMinimalFragment("auth-service");
    writeFragmentToDisk(specsDir, "auth-service", fragment);
    writeIndexToDisk(specsDir, ["auth-service"]);

    const result = await linkFileToSpec("/code/AuthService.ts", specsDir);
    expect(result).not.toBeNull();
    expect(result!.feature).toBe("auth-service");
  });

  it("returns the correct fragment content with nodes and edges", async () => {
    const fragment = makeMinimalFragment("payment-gateway");
    writeFragmentToDisk(specsDir, "payment-gateway", fragment);
    writeIndexToDisk(specsDir, ["payment-gateway"]);

    const result = await linkFileToSpec("/src/payment-gateway.ts", specsDir);
    expect(result).not.toBeNull();
    expect(result!.fragment.nodes.some((n) => n.type === "constraint")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// reviewFile — Critical tier two-pass
// ---------------------------------------------------------------------------

describe("reviewFile — Critical tier sequential deepening", () => {
  let testDir: string;
  let testFile: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-critical-"));
    testFile = join(testDir, "user-login.ts");
    writeFileSync(testFile, "export function login() {}\n", "utf-8");

    specsDir = join(testDir, "specs");
    // Create a fragment that classifies as Critical (authentication service keyword)
    const criticalFragment: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "user-login",
      nodes: [
        { id: "f1", type: "feature", name: "user-login" },
        { id: "sc1", type: "scenario", name: "Login flow", featureId: "f1" },
        {
          id: "step1",
          type: "step",
          keyword: "When" as const,
          text: "the authentication service validates credentials and starts a session",
          scenarioId: "sc1",
        },
      ],
      edges: [],
      cross_refs: [],
    };
    writeFragmentToDisk(specsDir, "user-login", criticalFragment);
    writeIndexToDisk(specsDir, ["user-login"]);
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("Critical tier runs two LLM passes", async () => {
    let callCount = 0;
    const gw: LLMGateway = {
      async chat(): Promise<LLMResponse> {
        callCount++;
        return {
          content: '{"issues": [], "suggestions": []}',
          model: "mock",
          usage: { inputTokens: 100, outputTokens: 50 },
        };
      },
      estimateCost(): LLMCostEstimate {
        return { estimatedInputTokens: 100, estimatedOutputTokens: 200, estimatedCostUsd: 0.001 };
      },
      async isAvailable(): Promise<boolean> { return true; },
      getProvider(): LLMProvider { return "anthropic"; },
      getTotalSpend(): number { return 0; },
    };

    const result = await reviewFile(testFile, gw, { projectRoot: testDir });
    expect(result.tier).toBe("Critical");
    expect(callCount).toBe(2);
  });
});
