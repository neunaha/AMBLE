/**
 * `amble sync` — detect spec/test drift.
 *
 * Shows which scenarios have no matching test and which tests have no
 * matching scenario. Also exposed as `amble spec sync`.
 */

import type { Command } from "commander";
import { join } from "node:path";
import { resolveProjectDir } from "../resolve-project.js";
import { detectDrift, resolveTestDir } from "../../core/drift/drift-detector.js";
import type { DriftResult } from "../../core/drift/drift-detector.js";

// ---------------------------------------------------------------------------
// Output rendering
// ---------------------------------------------------------------------------

function progressBar(pct: number, width = 20): string {
  const filled = Math.round((pct / 100) * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

function renderPlain(result: DriftResult, projectName: string): void {
  console.log(`\nAMBLE Spec Sync${projectName ? ` — ${projectName}` : ""}\n`);

  if (result.unmatchedScenarios.length > 0) {
    console.log(`  Scenarios without matching tests (${result.unmatchedScenarios.length}):`);
    for (const s of result.unmatchedScenarios) {
      console.log(`    ✗ ${s.feature} / "${s.title}"`);
    }
    console.log();
  }

  if (result.unmatchedTests.length > 0) {
    console.log(`  Tests without matching scenarios (${result.unmatchedTests.length}):`);
    for (const t of result.unmatchedTests) {
      console.log(`    ✗ ${t.file}: "${t.name}"`);
    }
    console.log();
  }

  if (result.unmatchedScenarios.length === 0 && result.unmatchedTests.length === 0) {
    console.log("  No drift detected — all scenarios and tests are matched.\n");
  }

  const bar = progressBar(result.coveragePct);
  console.log(`  Matched (${result.matched.length}):  ${bar}  ${result.coveragePct}% coverage`);

  const driftItems = result.unmatchedScenarios.length + result.unmatchedTests.length;
  if (driftItems > 0) {
    console.log(`  Drift score:   ${result.driftPct}% — ${driftItems} item${driftItems !== 1 ? "s" : ""} need attention`);
  } else {
    console.log(`  Drift score:   0% — fully in sync`);
  }
  console.log();
}

function renderJson(result: DriftResult): void {
  console.log(JSON.stringify(result, null, 2));
}

// ---------------------------------------------------------------------------
// Shared action
// ---------------------------------------------------------------------------

interface SyncOptions {
  dir: string;
  project?: string;
  testDir?: string;
  threshold: number;
  json?: boolean;
}

async function runSync(options: SyncOptions): Promise<void> {
  const projectRoot = resolveProjectDir(options);
  const specsDir = join(projectRoot, "specs");
  const testDir = resolveTestDir(projectRoot, options.testDir);
  const projectName = options.project ?? "";

  const result = detectDrift({
    specsDir,
    testDir,
    threshold: options.threshold,
  });

  if (options.json) {
    renderJson(result);
  } else {
    renderPlain(result, projectName);
  }

  if (result.driftPct > 0) {
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerSyncCommand(program: Command): void {
  program
    .command("sync")
    .description("Detect spec/test drift — show unmatched scenarios and tests")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--test-dir <path>", "Directory to scan for tests (default: auto-detect)")
    .option("--json", "Output as JSON")
    .option("--threshold <n>", "Similarity threshold 0-100", (v) => parseInt(v, 10), 60)
    .action(runSync);
}

export function registerSpecSyncSubcommand(spec: Command): void {
  spec
    .command("sync")
    .description("Detect spec/test drift — show unmatched scenarios and tests")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--test-dir <path>", "Directory to scan for tests (default: auto-detect)")
    .option("--json", "Output as JSON")
    .option("--threshold <n>", "Similarity threshold 0-100", (v) => parseInt(v, 10), 60)
    .action(runSync);
}
