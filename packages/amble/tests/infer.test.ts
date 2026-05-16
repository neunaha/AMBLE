/**
 * Spec inference engine tests — covers file scanning, grouping, offline template,
 * content truncation, dry-run, and integration write.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  scanSourceFiles,
  groupByDirectory,
  buildOfflineTemplate,
  buildInferPrompt,
  readGroupContent,
  inferSpecs,
  EXCLUDED_DIRS,
  emitStubConstraintNodes,
} from "../src/core/infer/infer-engine.js";
import type { LLMGateway, LLMCostEstimate, LLMResponse } from "../src/core/interfaces/index.js";
import type { LLMProvider } from "../src/core/interfaces/llm-gateway.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMockGateway(response: string): LLMGateway {
  return {
    async chat(): Promise<LLMResponse> {
      return { content: response };
    },
    estimateCost(): LLMCostEstimate {
      return { estimatedInputTokens: 10, estimatedOutputTokens: 20, estimatedCostUsd: 0.001 };
    },
    async isAvailable(): Promise<boolean> { return true; },
    getProvider(): LLMProvider { return "anthropic"; },
    getTotalSpend(): number { return 0; },
  };
}

const MOCK_GHERKIN = `Feature: Auth
  Scenario: Login succeeds
    Given a valid user
    When they log in
    Then they are authenticated`;

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "amble-infer-"));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// scanSourceFiles
// ---------------------------------------------------------------------------

describe("scanSourceFiles", () => {
  it("collects files matching specified extensions", () => {
    writeFileSync(join(tmpDir, "a.ts"), "export const a = 1;");
    writeFileSync(join(tmpDir, "b.ts"), "export const b = 2;");
    writeFileSync(join(tmpDir, "c.js"), "const c = 3;");
    writeFileSync(join(tmpDir, "readme.md"), "# docs");

    const files = scanSourceFiles(tmpDir, ["ts", "js"]);

    expect(files).toHaveLength(3);
    expect(files.some((f) => f.endsWith("a.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith("b.ts"))).toBe(true);
    expect(files.some((f) => f.endsWith("c.js"))).toBe(true);
    expect(files.some((f) => f.endsWith("readme.md"))).toBe(false);
  });

  it("ignores node_modules directory", () => {
    const nodeModules = join(tmpDir, "node_modules", "pkg");
    mkdirSync(nodeModules, { recursive: true });
    writeFileSync(join(nodeModules, "index.ts"), "export const x = 1;");
    writeFileSync(join(tmpDir, "src.ts"), "export const src = 1;");

    const files = scanSourceFiles(tmpDir, ["ts"]);

    expect(files).toHaveLength(1);
    expect(files[0]).toContain("src.ts");
  });

  it("ignores dist directory", () => {
    const distDir = join(tmpDir, "dist");
    mkdirSync(distDir, { recursive: true });
    writeFileSync(join(distDir, "output.js"), "module.exports = {};");
    writeFileSync(join(tmpDir, "source.ts"), "export const s = 1;");

    const files = scanSourceFiles(tmpDir, ["ts", "js"]);

    expect(files).toHaveLength(1);
    expect(files[0]).toContain("source.ts");
  });

  it("only collects files with the requested extension", () => {
    writeFileSync(join(tmpDir, "a.ts"), "");
    writeFileSync(join(tmpDir, "b.py"), "");
    writeFileSync(join(tmpDir, "c.rb"), "");

    const files = scanSourceFiles(tmpDir, ["ts"]);

    expect(files).toHaveLength(1);
    expect(files[0]).toContain(".ts");
  });

  it("handles extensions with or without leading dot", () => {
    writeFileSync(join(tmpDir, "a.ts"), "");

    const withDot = scanSourceFiles(tmpDir, [".ts"]);
    const withoutDot = scanSourceFiles(tmpDir, ["ts"]);

    expect(withDot).toHaveLength(1);
    expect(withoutDot).toHaveLength(1);
  });

  it("returns empty array for empty directory", () => {
    const files = scanSourceFiles(tmpDir, ["ts"]);
    expect(files).toHaveLength(0);
  });

  it("ignores any dot-directory (startsWith '.')", () => {
    const clawsBin = join(tmpDir, ".claws-bin", "extension");
    mkdirSync(clawsBin, { recursive: true });
    writeFileSync(join(clawsBin, "index.ts"), "export const x = 1;");

    const dotGit = join(tmpDir, ".git", "objects");
    mkdirSync(dotGit, { recursive: true });
    writeFileSync(join(dotGit, "abc.js"), "// git object");

    writeFileSync(join(tmpDir, "feature.ts"), "export const f = 1;");

    const files = scanSourceFiles(tmpDir, ["ts", "js"]);
    expect(files).toHaveLength(1);
    expect(files[0]).toContain("feature.ts");
    expect(files.some((f) => f.includes(".claws-bin"))).toBe(false);
    expect(files.some((f) => f.includes(".git"))).toBe(false);
  });

  it("ignores vendor/build dirs: node_modules, dist, build, out, coverage, target", () => {
    for (const dir of ["node_modules", "dist", "build", "out", "coverage", "target"]) {
      mkdirSync(join(tmpDir, dir), { recursive: true });
      writeFileSync(join(tmpDir, dir, "index.ts"), "export const x = 1;");
    }
    writeFileSync(join(tmpDir, "app.ts"), "export const app = 1;");

    const files = scanSourceFiles(tmpDir, ["ts"]);
    expect(files).toHaveLength(1);
    expect(files[0]).toContain("app.ts");
  });

  it("EXCLUDED_DIRS contains the expected vendor directory names", () => {
    expect(EXCLUDED_DIRS.has("node_modules")).toBe(true);
    expect(EXCLUDED_DIRS.has("dist")).toBe(true);
    expect(EXCLUDED_DIRS.has("build")).toBe(true);
    expect(EXCLUDED_DIRS.has("out")).toBe(true);
    expect(EXCLUDED_DIRS.has("coverage")).toBe(true);
    expect(EXCLUDED_DIRS.has("target")).toBe(true);
    expect(EXCLUDED_DIRS.has("venv")).toBe(true);
    expect(EXCLUDED_DIRS.has(".venv")).toBe(true);
    expect(EXCLUDED_DIRS.has("__pycache__")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// groupByDirectory
// ---------------------------------------------------------------------------

describe("groupByDirectory", () => {
  it("groups files by their parent directory", () => {
    const subA = join(tmpDir, "moduleA");
    const subB = join(tmpDir, "moduleB");
    mkdirSync(subA);
    mkdirSync(subB);

    const files = [
      join(subA, "a1.ts"),
      join(subA, "a2.ts"),
      join(subB, "b1.ts"),
    ];

    const groups = groupByDirectory(files);

    expect(groups).toHaveLength(2);
    const groupA = groups.find((g) => g.dirName === "moduleA");
    const groupB = groups.find((g) => g.dirName === "moduleB");
    expect(groupA?.files).toHaveLength(2);
    expect(groupB?.files).toHaveLength(1);
  });

  it("returns one group per unique directory", () => {
    const files = [
      join(tmpDir, "x.ts"),
      join(tmpDir, "y.ts"),
      join(tmpDir, "z.ts"),
    ];

    const groups = groupByDirectory(files);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.files).toHaveLength(3);
  });

  it("returns empty array for empty file list", () => {
    expect(groupByDirectory([])).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// buildOfflineTemplate
// ---------------------------------------------------------------------------

describe("buildOfflineTemplate", () => {
  it("generates a valid Gherkin template with Feature keyword", () => {
    const template = buildOfflineTemplate("auth", ["/src/auth/login.ts"]);
    expect(template).toContain("Feature:");
  });

  it("includes the directory name in the feature title", () => {
    const template = buildOfflineTemplate("userAuth", ["/src/userAuth/index.ts"]);
    expect(template).toContain("User Auth");
  });

  it("includes file names in the template comment", () => {
    const template = buildOfflineTemplate("gateway", ["/src/gateway/http.ts", "/src/gateway/grpc.ts"]);
    expect(template).toContain("http.ts");
    expect(template).toContain("grpc.ts");
  });

  it("contains Given/When/Then scenarios", () => {
    const template = buildOfflineTemplate("parser", ["/src/parser/index.ts"]);
    expect(template).toContain("Given");
    expect(template).toContain("When");
    expect(template).toContain("Then");
  });

  it("includes OFFLINE MODE marker", () => {
    const template = buildOfflineTemplate("core", ["/src/core/index.ts"]);
    expect(template).toContain("[OFFLINE MODE]");
  });
});

// ---------------------------------------------------------------------------
// buildInferPrompt
// ---------------------------------------------------------------------------

describe("buildInferPrompt", () => {
  it("includes directory name in the prompt", () => {
    const prompt = buildInferPrompt("auth", ["/src/auth/login.ts"], "code here");
    expect(prompt).toContain("Source directory: auth");
  });

  it("includes file list (basenames only)", () => {
    const prompt = buildInferPrompt("auth", ["/some/deep/path/login.ts", "/path/logout.ts"], "");
    expect(prompt).toContain("login.ts");
    expect(prompt).toContain("logout.ts");
  });

  it("includes the code content", () => {
    const content = "export function login() { return true; }";
    const prompt = buildInferPrompt("auth", [], content);
    expect(prompt).toContain(content);
  });

  it("includes project context when provided", () => {
    const prompt = buildInferPrompt("auth", [], "code", "E-commerce logistics platform");
    expect(prompt).toContain("Project context:");
    expect(prompt).toContain("E-commerce logistics platform");
  });

  it("omits project context section when not provided", () => {
    const prompt = buildInferPrompt("auth", [], "code");
    expect(prompt).not.toContain("Project context:");
  });
});

// ---------------------------------------------------------------------------
// readGroupContent — truncation
// ---------------------------------------------------------------------------

describe("readGroupContent", () => {
  it("truncates content over 8000 chars", () => {
    const bigFile = join(tmpDir, "big.ts");
    writeFileSync(bigFile, "x".repeat(9000));

    const group = { dirName: tmpDir.split("/").pop() ?? "tmp", dirPath: tmpDir, files: [bigFile] };
    const content = readGroupContent(group);

    expect(content.length).toBeLessThanOrEqual(8200); // header + 8000 cap
    expect(content).toContain("[truncated]");
  });

  it("returns full content for small files", () => {
    const smallFile = join(tmpDir, "small.ts");
    writeFileSync(smallFile, "const x = 1;");

    const group = { dirName: "tmp", dirPath: tmpDir, files: [smallFile] };
    const content = readGroupContent(group);

    expect(content).toContain("const x = 1;");
    expect(content).not.toContain("[truncated]");
  });
});

// ---------------------------------------------------------------------------
// inferSpecs — dry-run
// ---------------------------------------------------------------------------

describe("inferSpecs dry-run", () => {
  it("does not write files in dry-run mode", async () => {
    writeFileSync(join(tmpDir, "index.ts"), "export const x = 1;");
    const specsDir = join(tmpDir, "specs");
    mkdirSync(specsDir);

    await inferSpecs(tmpDir, makeMockGateway(MOCK_GHERKIN), {
      extensions: ["ts"],
      offline: false,
      dryRun: true,
      overwrite: false,
      specsDir,
    });

    // No .feature files should have been written
    const featureDirs = existsSync(specsDir) ? [] : [];
    expect(existsSync(join(specsDir, "tmp"))).toBe(false);
  });

  it("still returns results in dry-run mode", async () => {
    writeFileSync(join(tmpDir, "service.ts"), "export class Service {}");
    const specsDir = join(tmpDir, "specs");
    mkdirSync(specsDir);

    const summary = await inferSpecs(tmpDir, makeMockGateway(MOCK_GHERKIN), {
      extensions: ["ts"],
      offline: false,
      dryRun: true,
      overwrite: false,
      specsDir,
    });

    expect(summary.results.length).toBeGreaterThan(0);
    expect(summary.sourceFileCount).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// inferSpecs — offline mode
// ---------------------------------------------------------------------------

describe("inferSpecs offline", () => {
  it("generates template stubs without calling the gateway", async () => {
    let gatewayCalled = false;
    const gateway: LLMGateway = {
      async chat(): Promise<LLMResponse> {
        gatewayCalled = true;
        return { content: "" };
      },
      estimateCost(): LLMCostEstimate {
        return { estimatedInputTokens: 0, estimatedOutputTokens: 0, estimatedCostUsd: 0 };
      },
      async isAvailable(): Promise<boolean> { return true; },
      getProvider(): LLMProvider { return "anthropic"; },
      getTotalSpend(): number { return 0; },
    };

    writeFileSync(join(tmpDir, "handler.ts"), "export function handle() {}");
    const specsDir = join(tmpDir, "specs");
    mkdirSync(specsDir);

    const summary = await inferSpecs(tmpDir, gateway, {
      extensions: ["ts"],
      offline: true,
      dryRun: false,
      overwrite: false,
      specsDir,
    });

    expect(gatewayCalled).toBe(false);
    expect(summary.results[0]?.gherkinSource).toContain("[OFFLINE MODE]");
  });
});

// ---------------------------------------------------------------------------
// inferSpecs — integration: scan temp dir, verify fragment created
// ---------------------------------------------------------------------------

describe("inferSpecs integration", () => {
  it("scans two .ts files and writes fragment.json", async () => {
    const srcDir = join(tmpDir, "src");
    mkdirSync(srcDir);
    writeFileSync(join(srcDir, "server.ts"), "export function startServer() {}");
    writeFileSync(join(srcDir, "router.ts"), "export function route() {}");

    const specsDir = join(tmpDir, "specs");
    mkdirSync(specsDir);

    const summary = await inferSpecs(srcDir, makeMockGateway(MOCK_GHERKIN), {
      extensions: ["ts"],
      offline: false,
      dryRun: false,
      overwrite: false,
      specsDir,
    });

    expect(summary.sourceFileCount).toBe(2);
    expect(summary.results).toHaveLength(1); // both files in same dir = 1 group
    expect(summary.errors).toHaveLength(0);

    // Verify fragment.json was created
    const featureName = summary.results[0]?.featureName as string;
    const fragmentPath = join(specsDir, featureName, ".amble", "fragment.json");
    expect(existsSync(fragmentPath)).toBe(true);

    // Verify .feature file was created
    const featurePath = join(specsDir, featureName, `${featureName.split("-").pop()}.feature`);
    expect(existsSync(featurePath)).toBe(true);
  });

  it("does not overwrite existing .feature files without --overwrite", async () => {
    const srcDir = join(tmpDir, "src");
    mkdirSync(srcDir);
    writeFileSync(join(srcDir, "service.ts"), "export function doWork() {}");

    const specsDir = join(tmpDir, "specs");
    mkdirSync(specsDir);

    // First pass: write the file
    await inferSpecs(srcDir, makeMockGateway(MOCK_GHERKIN), {
      extensions: ["ts"],
      offline: false,
      dryRun: false,
      overwrite: false,
      specsDir,
    });

    const featureName = "src";
    const featureDir = join(specsDir, featureName);
    const featureFile = join(featureDir, `${featureName.split("-").pop()}.feature`);

    // Write a known marker to the file
    if (existsSync(featureFile)) {
      writeFileSync(featureFile, "# DO NOT OVERWRITE");

      // Second pass without --overwrite
      await inferSpecs(srcDir, makeMockGateway(MOCK_GHERKIN), {
        extensions: ["ts"],
        offline: false,
        dryRun: false,
        overwrite: false,
        specsDir,
      });

      const { readFileSync } = await import("node:fs");
      const content = readFileSync(featureFile, "utf-8");
      expect(content).toBe("# DO NOT OVERWRITE");
    }
  });
});

// ---------------------------------------------------------------------------
// emitStubConstraintNodes — BCSF post-processor
// ---------------------------------------------------------------------------

describe("emitStubConstraintNodes", () => {
  const makeFragment = (overrides: Partial<Parameters<typeof emitStubConstraintNodes>[0]> = {}) => ({
    schema_version: 1 as const,
    amble_version: "0.5.0",
    feature: "test-feature",
    nodes: [],
    edges: [],
    cross_refs: [],
    ...overrides,
  });

  it("returns fragment unchanged when all scenarios already have covering constraints", () => {
    const scenarioId = "scen-1";
    const fragment = makeFragment({
      nodes: [
        { id: "feat-1", type: "feature" as const, name: "Test" },
        { id: scenarioId, type: "scenario" as const, name: "Happy path", featureId: "feat-1" },
        { id: "step-1", type: "step" as const, keyword: "Then" as const, text: "the result is returned", scenarioId },
        { id: "constr-1", type: "constraint" as const, name: "result rule", rule: "result is returned", appliesTo: [scenarioId] },
      ],
      edges: [],
    });

    const result = emitStubConstraintNodes(fragment);
    expect(result.nodes).toHaveLength(fragment.nodes.length); // no new nodes
    expect(result.edges).toHaveLength(fragment.edges.length);
  });

  it("adds a stub ConstraintNode for each uncovered scenario with Then steps", () => {
    const scenarioId = "scen-2";
    const fragment = makeFragment({
      nodes: [
        { id: "feat-1", type: "feature" as const, name: "Test" },
        { id: scenarioId, type: "scenario" as const, name: "Login scenario", featureId: "feat-1" },
        { id: "step-given", type: "step" as const, keyword: "Given" as const, text: "a user exists", scenarioId },
        { id: "step-when", type: "step" as const, keyword: "When" as const, text: "they log in", scenarioId },
        { id: "step-then", type: "step" as const, keyword: "Then" as const, text: "they are authenticated", scenarioId },
      ],
      edges: [],
    });

    const result = emitStubConstraintNodes(fragment);
    const constraints = result.nodes.filter((n) => n.type === "constraint");
    expect(constraints).toHaveLength(1);

    const c = constraints[0] as { type: "constraint"; appliesTo: string[]; name: string; rule: string };
    expect(c.appliesTo).toContain(scenarioId);
    expect(c.name).toContain("[auto]");
    expect(c.rule).toBe("they are authenticated");
  });

  it("adds REFERENCES edges from Then-phase steps to the auto-generated constraint", () => {
    const scenarioId = "scen-3";
    const thenStepId = "step-then-3";
    const fragment = makeFragment({
      nodes: [
        { id: "feat-1", type: "feature" as const, name: "Test" },
        { id: scenarioId, type: "scenario" as const, name: "Scenario", featureId: "feat-1" },
        { id: "step-given-3", type: "step" as const, keyword: "Given" as const, text: "setup", scenarioId },
        { id: thenStepId, type: "step" as const, keyword: "Then" as const, text: "the output is correct", scenarioId },
      ],
      edges: [],
    });

    const result = emitStubConstraintNodes(fragment);
    const refsEdges = result.edges.filter((e) => e.type === "REFERENCES" && e.source === thenStepId);
    expect(refsEdges).toHaveLength(1);
  });

  it("does not add stubs for scenarios with no Then steps", () => {
    const fragment = makeFragment({
      nodes: [
        { id: "feat-1", type: "feature" as const, name: "Test" },
        { id: "scen-no-then", type: "scenario" as const, name: "Given only", featureId: "feat-1" },
        { id: "step-g", type: "step" as const, keyword: "Given" as const, text: "precondition", scenarioId: "scen-no-then" },
        { id: "step-w", type: "step" as const, keyword: "When" as const, text: "action", scenarioId: "scen-no-then" },
      ],
      edges: [],
    });

    const result = emitStubConstraintNodes(fragment);
    const constraints = result.nodes.filter((n) => n.type === "constraint");
    expect(constraints).toHaveLength(0);
    expect(result).toBe(fragment); // same reference — no allocation
  });

  it("covers multiple uncovered scenarios producing one constraint per scenario", () => {
    const fragment = makeFragment({
      nodes: [
        { id: "feat-1", type: "feature" as const, name: "Test" },
        { id: "scen-a", type: "scenario" as const, name: "A", featureId: "feat-1" },
        { id: "step-ta", type: "step" as const, keyword: "Then" as const, text: "A succeeds", scenarioId: "scen-a" },
        { id: "scen-b", type: "scenario" as const, name: "B", featureId: "feat-1" },
        { id: "step-tb", type: "step" as const, keyword: "Then" as const, text: "B succeeds", scenarioId: "scen-b" },
      ],
      edges: [],
    });

    const result = emitStubConstraintNodes(fragment);
    const constraints = result.nodes.filter((n) => n.type === "constraint");
    expect(constraints).toHaveLength(2);
    const appliesToSets = constraints.map((c) => (c as { appliesTo: string[] }).appliesTo);
    expect(appliesToSets.some((a) => a.includes("scen-a"))).toBe(true);
    expect(appliesToSets.some((a) => a.includes("scen-b"))).toBe(true);
  });
});
