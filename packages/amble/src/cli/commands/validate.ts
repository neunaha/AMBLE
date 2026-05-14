/**
 * `amble spec validate` command — SNF quality gate.
 *
 * PURPOSE:
 *   Runs Specification Normal Form checks on one or all features.
 *   Reports violations with severity, explanation, and actionable suggestions.
 *   Exit code 1 if any definitive (non-heuristic) SNF errors are found.
 *
 * NORMAL FORMS CHECKED:
 *   1SNF  — Atomic behaviors (definitive: multiple When steps; heuristic: name contains "and")
 *   2SNF  — Domain coherence (heuristic: mixed domain keywords)
 *   3SNF  — Rule isolation (heuristic: modal verbs in Given steps)
 *   BCSF  — Full traceability (definitive: Then assertions without ConstraintNode)
 *
 * USAGE:
 *   amble spec validate --feature <name>   Validate a single feature
 *   amble spec validate --all              Validate all features
 *
 * OPTIONS:
 *   --dir <path>       Project root directory (default: .)
 *   --project <name>   Registered project name (alternative to --dir)
 *   --json             Output results as JSON
 *   --errors-only      Show only definitive errors (skip best-effort warnings)
 *   --score            Show quality score only (no violation details)
 *
 * EXIT CODES:
 *   0 — No definitive errors (warnings may exist)
 *   1 — Definitive SNF errors found OR feature not found
 *
 * WIRING:
 *   SNF checks also run automatically during 'amble spec generate'.
 *   This command is for bulk validation or CI pipeline integration.
 */

import type { Command } from "commander";
import { join } from "node:path";
import { resolveProjectDir } from "../resolve-project.js";
import { readFeatureList } from "../../storage/file-writer.js";
import { readFragment } from "../../storage/fragment-reader.js";
import { checkSNF } from "../../core/snf/checker.js";
import { computeSNFScore } from "../../core/snf/scorer.js";
import { getSuggestion } from "../../core/snf/suggestions.js";
import type { SNFCheckResult } from "../../core/snf/checker.js";
import type { SNFScore } from "../../core/snf/scorer.js";

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const GRADE_LABEL: Record<string, string> = {
  good:       "good",
  acceptable: "acceptable",
  poor:       "poor",
};

const GRADE_EMOJI: Record<string, string> = {
  good:       "✅",
  acceptable: "🟡",
  poor:       "🔴",
};

export function formatViolationLine(v: { message: string; suggestion: string; definitive: boolean }): string {
  const icon = v.definitive ? "✗" : "⚠";
  const tag = v.definitive ? "" : " (best-effort)";
  return `    ${icon} ${v.message}${tag}\n      → ${v.suggestion}`;
}

function scoreBar(score: number): string {
  const filled = Math.round(score / 10);
  return "█".repeat(filled) + "░".repeat(10 - filled);
}

function printSingleResult(
  result: SNFCheckResult,
  score: SNFScore,
  errorsOnly: boolean,
): boolean {
  // Returns true if definitive errors found
  const violations = errorsOnly
    ? result.violations.filter((v) => v.definitive && (v.type === "1SNF" || v.type === "BCSF"))
    : result.violations;

  const definitiveErrors = result.violations.filter(
    (v) => v.definitive && (v.type === "1SNF" || v.type === "BCSF"),
  );

  console.log(`\n  Feature: ${result.featureName}`);
  console.log(`  Score:   ${scoreBar(score.overall)} ${score.overall}/100 — ${GRADE_EMOJI[score.grade]} ${GRADE_LABEL[score.grade]}`);

  if (violations.length === 0) {
    console.log(`  Status:  ✓ No violations found\n`);
    return false;
  }

  const errors = violations.filter((v) => v.definitive && (v.type === "1SNF" || v.type === "BCSF"));
  const warnings = violations.filter((v) => !(v.definitive && (v.type === "1SNF" || v.type === "BCSF")));

  if (errors.length > 0) {
    console.log(`  Status:  ✗ ${errors.length} error(s), ${warnings.length} warning(s)\n`);
  } else {
    console.log(`  Status:  ⚠ ${warnings.length} warning(s) — no blocking errors\n`);
  }

  // Print violation groups by type
  const byType = new Map<string, typeof violations[0][]>();
  for (const v of violations) {
    const list = byType.get(v.type) ?? [];
    list.push(v);
    byType.set(v.type, list);
  }

  for (const [type, typeViolations] of byType) {
    const suggestion = getSuggestion(type as "1SNF" | "2SNF" | "3SNF" | "BCSF");
    console.log(`  [${type}] ${suggestion.title} (${typeViolations.length} violation${typeViolations.length > 1 ? "s" : ""}):`);

    for (const v of typeViolations) {
      const icon = v.definitive ? "✗" : "⚠";
      const tag = v.definitive ? "" : " (best-effort)";
      console.log(`    ${icon} ${v.message}${tag}`);
      console.log(`      → ${v.suggestion}`);
    }
    console.log();
  }

  return definitiveErrors.length > 0;
}

// ---------------------------------------------------------------------------
// Command registration
// ---------------------------------------------------------------------------

export function registerValidateCommand(program: Command): void {
  // Note: This is registered under the `spec` parent command in spec.ts.
  // But for ergonomics, we also expose it as a top-level `amble validate` command here.
  // The spec.ts caller passes the `spec` Command as `program`.

  program
    .command("validate")
    .description("Run Specification Normal Form (SNF) checks on feature specs")
    .option("--feature <name>", "Validate a single feature")
    .option("--all", "Validate all features in the project")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--json", "Output results as JSON")
    .option("--errors-only", "Show only definitive errors (hide best-effort warnings)")
    .option("--score", "Show quality score summary only")
    .action(async (options: {
      feature?: string;
      all?: boolean;
      dir: string;
      project?: string;
      json?: boolean;
      errorsOnly?: boolean;
      score?: boolean;
    }) => {
      const projectRoot = resolveProjectDir(options);
      const specsDir = join(projectRoot, "specs");
      let foundDefinitiveErrors = false;

      // --- amble spec validate --feature <name> ---
      if (options.feature) {
        let fragment;
        try {
          fragment = readFragment(specsDir, options.feature);
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          console.error(`\n  Error: Could not read fragment for "${options.feature}": ${msg}\n`);
          const available = readFeatureList(specsDir);
          if (available.length > 0) {
            console.log(`  Available features: ${available.join(", ")}\n`);
          }
          process.exitCode = 1;
          return;
        }

        const result = checkSNF(fragment);
        const score = computeSNFScore(result);

        if (options.json) {
          console.log(JSON.stringify({ result, score }, null, 2));
          if (result.hasDefinitiveViolations) process.exitCode = 1;
          return;
        }

        if (options.score) {
          console.log(`\n  ${options.feature}: ${score.overall}/100 (${GRADE_EMOJI[score.grade]} ${score.grade})`);
          console.log(`    1SNF: -${score.deductions.snf1}  BCSF: -${score.deductions.bcsf}  2SNF: -${score.deductions.snf2}  3SNF: -${score.deductions.snf3}\n`);
          if (result.hasDefinitiveViolations) process.exitCode = 1;
          return;
        }

        foundDefinitiveErrors = printSingleResult(result, score, options.errorsOnly ?? false);
        if (foundDefinitiveErrors) process.exitCode = 1;
        return;
      }

      // --- amble spec validate --all ---
      if (options.all) {
        const featureNames = readFeatureList(specsDir);
        if (featureNames.length === 0) {
          console.log("\n  No features found. Run 'amble spec generate' first.\n");
          process.exitCode = 1;
          return;
        }

        console.log(`\n  Validating ${featureNames.length} feature(s)...\n`);

        const allResults: Array<{ result: SNFCheckResult; score: SNFScore }> = [];
        const skipped: string[] = [];

        for (const name of featureNames) {
          try {
            const fragment = readFragment(specsDir, name);
            const result = checkSNF(fragment);
            const score = computeSNFScore(result);
            allResults.push({ result, score });
          } catch {
            skipped.push(name);
          }
        }

        if (options.json) {
          console.log(JSON.stringify(allResults, null, 2));
          if (allResults.some((r) => r.result.hasDefinitiveViolations)) process.exitCode = 1;
          return;
        }

        // Summary table
        const totalViolations = allResults.reduce((s, r) => s + r.result.violations.length, 0);
        const featuresWith1SNF = allResults.filter((r) => r.result.counts.snf1 > 0).length;
        const featuresWith2SNF = allResults.filter((r) => r.result.counts.snf2 > 0).length;
        const featuresWith3SNF = allResults.filter((r) => r.result.counts.snf3 > 0).length;
        const featuresWithBCSF = allResults.filter((r) => r.result.counts.bcsf > 0).length;
        const avgScore = Math.round(allResults.reduce((s, r) => s + r.score.overall, 0) / allResults.length);

        console.log(`  Summary (${allResults.length} features, ${totalViolations} total violations):`);
        console.log(`  Average quality score: ${scoreBar(avgScore)} ${avgScore}/100\n`);
        console.log(`    1SNF violations: ${featuresWith1SNF} feature(s) affected`);
        console.log(`    2SNF violations: ${featuresWith2SNF} feature(s) affected`);
        console.log(`    3SNF violations: ${featuresWith3SNF} feature(s) affected`);
        console.log(`    BCSF violations: ${featuresWithBCSF} feature(s) affected`);
        console.log();

        if (options.score) {
          // Score-only mode: print the score table sorted by score ascending
          const sorted = [...allResults].sort((a, b) => a.score.overall - b.score.overall);
          for (const { result, score } of sorted) {
            console.log(`    ${GRADE_EMOJI[score.grade]} ${score.overall.toString().padStart(3)}/100  ${result.featureName}`);
          }
          console.log();
          if (allResults.some((r) => r.result.hasDefinitiveViolations)) process.exitCode = 1;
          return;
        }

        // Show features with definitive errors first
        const withErrors = allResults.filter((r) => r.result.hasDefinitiveViolations);
        const withWarningsOnly = allResults.filter((r) => !r.result.hasDefinitiveViolations && r.result.violations.length > 0);

        if (withErrors.length > 0) {
          console.log(`  Features with definitive errors (${withErrors.length}):`);
          for (const { result, score } of withErrors) {
            printSingleResult(result, score, false);
          }
          foundDefinitiveErrors = true;
        }

        if (withWarningsOnly.length > 0 && !options.errorsOnly) {
          console.log(`  Features with warnings only (${withWarningsOnly.length}):`);
          for (const { result, score } of withWarningsOnly) {
            printSingleResult(result, score, false);
          }
        }

        const clean = allResults.filter((r) => r.result.violations.length === 0);
        if (clean.length > 0) {
          console.log(`  ✓ Clean features (${clean.length}): ${clean.map((r) => r.result.featureName).join(", ")}\n`);
        }

        if (skipped.length > 0) {
          console.log(`  ⚠ Skipped (missing fragments): ${skipped.join(", ")}`);
          console.log(`    Run 'amble graph rebuild' to regenerate.\n`);
        }

        if (foundDefinitiveErrors) process.exitCode = 1;
        return;
      }

      // No option provided
      console.log("\n  Usage:");
      console.log("    amble spec validate --feature <name>   Validate a single feature");
      console.log("    amble spec validate --all              Validate all features");
      console.log("\n  Options:");
      console.log("    --errors-only     Show only blocking errors");
      console.log("    --score           Show quality scores only (no violation details)");
      console.log("    --json            JSON output\n");
    });
}
