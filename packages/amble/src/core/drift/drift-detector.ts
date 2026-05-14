/**
 * Drift Detector — fuzzy matching between spec scenarios and test names.
 *
 * Identifies which scenarios have no matching test ("unmatched scenarios")
 * and which tests have no matching scenario ("unmatched tests").
 */

import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { readFeatureList } from "../../storage/file-writer.js";
import { logger } from "../../utils/logger.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ScenarioRef {
  readonly feature: string;
  readonly title: string;
}

export interface TestRef {
  readonly file: string;
  readonly name: string;
}

export interface MatchedPair {
  readonly scenario: ScenarioRef;
  readonly test: TestRef;
}

export interface DriftResult {
  readonly unmatchedScenarios: readonly ScenarioRef[];
  readonly unmatchedTests: readonly TestRef[];
  readonly matched: readonly MatchedPair[];
  readonly totalScenarios: number;
  readonly totalTests: number;
  readonly coveragePct: number;
  readonly driftPct: number;
}

// ---------------------------------------------------------------------------
// String utilities
// ---------------------------------------------------------------------------

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function similarity(a: string, b: string): number {
  const na = normalize(a);
  const nb = normalize(b);
  if (na === nb) return 1;
  const wordsA = na.split(" ").filter((w) => w.length > 0);
  const wordsB = nb.split(" ").filter((w) => w.length > 0);
  if (wordsA.length === 0 || wordsB.length === 0) return 0;
  const intersection = wordsA.filter((w) => w.length > 3 && wordsB.includes(w));
  return (2 * intersection.length) / (wordsA.length + wordsB.length);
}

function isMatch(scenario: string, testName: string, threshold: number): boolean {
  const ns = normalize(scenario);
  const nt = normalize(testName);
  if (ns === nt) return true;
  if (ns.includes(nt) || nt.includes(ns)) return true;
  return similarity(scenario, testName) * 100 >= threshold;
}

// ---------------------------------------------------------------------------
// Scenario extraction — reads .feature files via fragment nodes
// ---------------------------------------------------------------------------

export function extractScenarios(specsDir: string): ScenarioRef[] {
  const features = readFeatureList(specsDir);
  const scenarios: ScenarioRef[] = [];

  for (const feature of features) {
    const featureFile = findFeatureFile(join(specsDir, feature));
    if (!featureFile) continue;

    try {
      const content = readFileSync(featureFile, "utf-8");
      const titles = parseScenarioTitles(content);
      for (const title of titles) {
        scenarios.push({ feature, title });
      }
    } catch {
      // skip unreadable files
    }
  }

  return scenarios;
}

function findFeatureFile(featureDir: string): string | undefined {
  if (!existsSync(featureDir)) return undefined;
  try {
    const files = readdirSync(featureDir).filter((f) => f.endsWith(".feature"));
    if (files.length === 0) return undefined;
    return join(featureDir, files[0] as string);
  } catch {
    return undefined;
  }
}

function parseScenarioTitles(content: string): string[] {
  const titles: string[] = [];
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    const m = trimmed.match(/^(?:Scenario|Scenario Outline|Example):\s*(.+)$/i);
    if (m?.[1]) titles.push(m[1].trim());
  }
  return titles;
}

// ---------------------------------------------------------------------------
// Test extraction — scans test files for it/test/describe blocks
// ---------------------------------------------------------------------------

const TEST_PATTERNS = [
  /\bit\s*\(\s*['"`](.+?)['"`]/g,
  /\btest\s*\(\s*['"`](.+?)['"`]/g,
  /\bdescribe\s*\(\s*['"`](.+?)['"`]/g,
];

export function extractTestNames(fileContent: string): string[] {
  const names: string[] = [];

  // Strip line comments and block comments before matching
  const stripped = fileContent
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");

  for (const pattern of TEST_PATTERNS) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(stripped)) !== null) {
      if (m[1]) names.push(m[1]);
    }
  }

  return names;
}

const TEST_FILE_EXTS = [".test.ts", ".spec.ts", ".test.js", ".spec.js"];

function isTestFile(name: string): boolean {
  return TEST_FILE_EXTS.some((ext) => name.endsWith(ext));
}

export function scanTestFiles(dir: string): TestRef[] {
  const refs: TestRef[] = [];

  if (!existsSync(dir)) return refs;

  function walk(current: string): void {
    let entries: string[];
    try {
      entries = readdirSync(current);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.startsWith(".") || entry === "node_modules" || entry === "dist") continue;
      const fullPath = join(current, entry);
      let stat: ReturnType<typeof statSync>;
      try {
        stat = statSync(fullPath);
      } catch {
        continue;
      }

      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (isTestFile(entry)) {
        try {
          const content = readFileSync(fullPath, "utf-8");
          const names = extractTestNames(content);
          const relPath = relative(dir, fullPath);
          for (const name of names) {
            refs.push({ file: relPath, name });
          }
        } catch {
          // skip unreadable
        }
      }
    }
  }

  walk(dir);
  return refs;
}

// ---------------------------------------------------------------------------
// Default test directory candidates
// ---------------------------------------------------------------------------

const DEFAULT_TEST_DIRS = ["src", "tests", "__tests__", "test", "spec"];

export function resolveTestDir(projectRoot: string, testDir?: string): string {
  if (testDir) return join(projectRoot, testDir);

  for (const candidate of DEFAULT_TEST_DIRS) {
    const p = join(projectRoot, candidate);
    if (existsSync(p)) return p;
  }

  return projectRoot;
}

// ---------------------------------------------------------------------------
// Core drift detection
// ---------------------------------------------------------------------------

export interface DetectDriftOptions {
  readonly specsDir: string;
  readonly testDir: string;
  readonly threshold?: number;
}

export function detectDrift(opts: DetectDriftOptions): DriftResult {
  const threshold = opts.threshold ?? 60;

  const scenarios = extractScenarios(opts.specsDir);
  const tests = scanTestFiles(opts.testDir);

  logger.debug("core/drift", "Scan start", { scenarioCount: scenarios.length, testFileCount: tests.length });

  const matchedScenarioIndices = new Set<number>();
  const matchedTestIndices = new Set<number>();
  const matched: MatchedPair[] = [];

  for (let si = 0; si < scenarios.length; si++) {
    const scenario = scenarios[si]!;
    logger.debug("core/drift", "Match attempt", { scenario: scenario.title, testCount: tests.length });

    for (let ti = 0; ti < tests.length; ti++) {
      const test = tests[ti]!;
      if (isMatch(scenario.title, test.name, threshold)) {
        if (!matchedScenarioIndices.has(si)) {
          matchedScenarioIndices.add(si);
          matchedTestIndices.add(ti);
          matched.push({ scenario, test });
          break;
        }
      }
    }
  }

  const unmatchedScenarios = scenarios.filter((_, i) => !matchedScenarioIndices.has(i));
  const unmatchedTests = tests.filter((_, i) => !matchedTestIndices.has(i));

  const total = scenarios.length + tests.length;
  const unmatchedTotal = unmatchedScenarios.length + unmatchedTests.length;
  const coveragePct = scenarios.length === 0 ? 100 : Math.round((matched.length / scenarios.length) * 100);
  const driftPct = total === 0 ? 0 : Math.round((unmatchedTotal / total) * 100);

  logger.debug("core/drift", "Final drift score", { coveragePct, driftPct, matched: matched.length });

  return {
    unmatchedScenarios,
    unmatchedTests,
    matched,
    totalScenarios: scenarios.length,
    totalTests: tests.length,
    coveragePct,
    driftPct,
  };
}
