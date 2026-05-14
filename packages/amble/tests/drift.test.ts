import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  normalize,
  similarity,
  extractTestNames,
  extractScenarios,
  scanTestFiles,
  detectDrift,
} from "../src/core/drift/drift-detector.js";

// ---------------------------------------------------------------------------
// normalize
// ---------------------------------------------------------------------------

describe("normalize", () => {
  it("lowercases and strips punctuation", () => {
    expect(normalize("User logs IN with Email!")).toBe("user logs in with email");
  });

  it("collapses multiple spaces", () => {
    expect(normalize("foo   bar  baz")).toBe("foo bar baz");
  });

  it("strips special characters", () => {
    expect(normalize("PE ratio (P/E) > 20")).toBe("pe ratio p e 20");
  });

  it("trims leading and trailing whitespace", () => {
    expect(normalize("  hello world  ")).toBe("hello world");
  });
});

// ---------------------------------------------------------------------------
// similarity
// ---------------------------------------------------------------------------

describe("similarity", () => {
  it("returns 1.0 for identical strings", () => {
    expect(similarity("User logs in", "User logs in")).toBe(1);
  });

  it("returns 0 for completely different strings", () => {
    const s = similarity("completely unrelated", "nothing matches here at all");
    expect(s).toBe(0);
  });

  it("returns > 0.5 for near-identical phrasing", () => {
    const s = similarity("User logs in with email", "user login with email");
    expect(s).toBeGreaterThan(0.5);
  });

  it("returns > 0 for partial overlap", () => {
    const s = similarity("System generates buy signal when RSI is low", "generate signal RSI");
    expect(s).toBeGreaterThan(0);
  });

  it("returns 0 for empty strings", () => {
    expect(similarity("", "something")).toBe(0);
    expect(similarity("something", "")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// extractTestNames
// ---------------------------------------------------------------------------

describe("extractTestNames", () => {
  it("finds it() blocks", () => {
    const src = `it("should calculate PE ratio", () => {})`;
    expect(extractTestNames(src)).toContain("should calculate PE ratio");
  });

  it("finds test() blocks", () => {
    const src = `test("fires alert on threshold breach", () => {})`;
    expect(extractTestNames(src)).toContain("fires alert on threshold breach");
  });

  it("finds describe() blocks", () => {
    const src = `describe("UserAuthentication", () => {})`;
    expect(extractTestNames(src)).toContain("UserAuthentication");
  });

  it("finds backtick-quoted names", () => {
    const src = "it(`user login flow`, () => {})";
    expect(extractTestNames(src)).toContain("user login flow");
  });

  it("ignores commented-out tests", () => {
    const src = [
      `// it("ignored commented test", () => {})`,
      `/* test("also ignored", () => {}) */`,
      `it("active test", () => {})`,
    ].join("\n");
    const names = extractTestNames(src);
    expect(names).not.toContain("ignored commented test");
    expect(names).not.toContain("also ignored");
    expect(names).toContain("active test");
  });
});

// ---------------------------------------------------------------------------
// Integration tests using a real temp directory
// ---------------------------------------------------------------------------

let tmpDir: string;

beforeEach(() => {
  tmpDir = join(tmpdir(), `amble-drift-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(tmpDir, { recursive: true });
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

function makeSpecsDir(): string {
  const specsDir = join(tmpDir, "specs");
  mkdirSync(specsDir, { recursive: true });
  return specsDir;
}

function addFeature(specsDir: string, featureName: string, scenarios: string[]): void {
  const featureDir = join(specsDir, featureName);
  mkdirSync(featureDir, { recursive: true });
  const lines = [`Feature: ${featureName}`, ""];
  for (const s of scenarios) {
    lines.push(`  Scenario: ${s}`);
    lines.push("    Given something");
    lines.push("");
  }
  writeFileSync(join(featureDir, `${featureName}.feature`), lines.join("\n"), "utf-8");
}

function makeTestFile(dir: string, filename: string, testNames: string[]): void {
  mkdirSync(dir, { recursive: true });
  const lines = testNames.map((n) => `it("${n}", () => {})`);
  writeFileSync(join(dir, filename), lines.join("\n"), "utf-8");
}

describe("detectDrift", () => {
  it("returns all scenarios unmatched when no tests exist", () => {
    const specsDir = makeSpecsDir();
    addFeature(specsDir, "auth", ["User logs in with email"]);
    const testDir = join(tmpDir, "empty-src");
    mkdirSync(testDir);

    const result = detectDrift({ specsDir, testDir });

    expect(result.unmatchedScenarios).toHaveLength(1);
    expect(result.unmatchedTests).toHaveLength(0);
    expect(result.coveragePct).toBe(0);
  });

  it("returns correct unmatched tests when scenarios are missing", () => {
    const specsDir = makeSpecsDir();
    const testDir = join(tmpDir, "src");
    makeTestFile(testDir, "auth.test.ts", ["should validate user credentials"]);

    const result = detectDrift({ specsDir, testDir });

    expect(result.unmatchedTests).toHaveLength(1);
    expect(result.unmatchedScenarios).toHaveLength(0);
  });

  it("100% coverage: 1 scenario + 1 matching test", () => {
    const specsDir = makeSpecsDir();
    addFeature(specsDir, "pe-ratio", ["User views PE ratio for a stock"]);
    const testDir = join(tmpDir, "src");
    makeTestFile(testDir, "pe-ratio.test.ts", ["user views PE ratio for a stock"]);

    const result = detectDrift({ specsDir, testDir });

    expect(result.matched).toHaveLength(1);
    expect(result.unmatchedScenarios).toHaveLength(0);
    expect(result.coveragePct).toBe(100);
  });

  it("0% coverage: 2 scenarios + 0 tests", () => {
    const specsDir = makeSpecsDir();
    addFeature(specsDir, "signals", [
      "System generates buy signal when RSI < 30",
      "System generates sell signal when RSI > 70",
    ]);
    const testDir = join(tmpDir, "empty");
    mkdirSync(testDir);

    const result = detectDrift({ specsDir, testDir });

    expect(result.coveragePct).toBe(0);
    expect(result.unmatchedScenarios).toHaveLength(2);
    expect(result.matched).toHaveLength(0);
  });

  it("partial match: fuzzy scenario title match via similarity", () => {
    const specsDir = makeSpecsDir();
    addFeature(specsDir, "alerts", ["Alert fires when latency exceeds threshold"]);
    const testDir = join(tmpDir, "src");
    makeTestFile(testDir, "alerts.test.ts", ["fires alert on latency threshold"]);

    const result = detectDrift({ specsDir, testDir, threshold: 30 });

    expect(result.matched.length).toBeGreaterThanOrEqual(1);
  });
});

describe("extractScenarios", () => {
  it("returns empty array for missing specs dir", () => {
    const specsDir = join(tmpDir, "nonexistent");
    expect(extractScenarios(specsDir)).toHaveLength(0);
  });

  it("extracts scenario titles from .feature files", () => {
    const specsDir = makeSpecsDir();
    addFeature(specsDir, "login", ["User logs in successfully", "User sees error for bad password"]);
    const scenarios = extractScenarios(specsDir);
    expect(scenarios).toHaveLength(2);
    expect(scenarios.map((s) => s.title)).toContain("User logs in successfully");
  });
});

describe("scanTestFiles", () => {
  it("recursively scans nested directories", () => {
    const testDir = join(tmpDir, "src");
    const nestedDir = join(testDir, "auth", "unit");
    mkdirSync(nestedDir, { recursive: true });
    writeFileSync(join(nestedDir, "login.test.ts"), `it("nested test", () => {})`, "utf-8");

    const refs = scanTestFiles(testDir);
    expect(refs.some((r) => r.name === "nested test")).toBe(true);
  });

  it("ignores node_modules", () => {
    const testDir = join(tmpDir, "src");
    const nmDir = join(testDir, "node_modules", "some-lib");
    mkdirSync(nmDir, { recursive: true });
    writeFileSync(join(nmDir, "lib.test.ts"), `it("should be ignored", () => {})`, "utf-8");

    const refs = scanTestFiles(testDir);
    expect(refs.every((r) => !r.file.includes("node_modules"))).toBe(true);
  });
});
