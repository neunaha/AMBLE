/**
 * `amble verify` — Tier 1 verification pipeline.
 *
 * Runs registered tools (ESLint, TypeScript compiler, test runner, Semgrep)
 * in parallel and produces a unified pass/fail report.
 *
 * EXIT CODES:
 *   0 — all checks passed
 *   1 — one or more checks failed
 */

import type { Command } from "commander";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveProjectDir } from "../resolve-project.js";
import { runVerificationPipeline, type VerificationReport, type VerifierResult } from "../../core/verify/pipeline.js";
import { PRESETS } from "../../core/verify/presets.js";

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function pad(s: string, len: number): string {
  return s.length >= len ? s : s + " ".repeat(len - s.length);
}

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function printReport(report: VerificationReport, projectPath: string): void {
  const tierBadge = report.tier ? `[${report.tier.toUpperCase()}]` : "";
  console.log(`\nAMBLE Verify — ${projectPath} ${tierBadge}\n`);

  for (const result of report.results) {
    const status = result.passed ? "✓" : "✗";
    const label = result.passed ? "passed" : "FAILED";
    const dur = formatDuration(result.durationMs);
    const errWarn = !result.passed && result.findings.length > 0
      ? ` — ${result.findings.filter(f => f.severity === "error").length} errors, ${result.findings.filter(f => f.severity === "warning").length} warnings`
      : "";
    console.log(`  ${status}  ${pad(result.name, 12)} ${pad(label, 8)} (${dur})${errWarn}`);

    if (!result.passed) {
      for (const finding of result.findings) {
        if (finding.severity === "error" || finding.severity === "warning") {
          const loc = finding.file
            ? `${finding.file}${finding.line !== undefined ? `:${finding.line}` : ""}  `
            : "";
          console.log(`     ${loc}${finding.severity}  ${finding.message}`);
        }
      }
    }
  }

  const failCount = report.results.filter((r) => !r.passed).length;
  const totalCount = report.results.length;
  const overallStatus = report.passed ? "PASSED" : "FAILED";
  const detail = report.passed
    ? `all ${totalCount} checks passed`
    : `${failCount} of ${totalCount} checks failed`;

  console.log(`\nOverall: ${overallStatus} — ${detail} (exit ${report.passed ? 0 : 1})\n`);
}

// ---------------------------------------------------------------------------
// Preset auto-detection
// ---------------------------------------------------------------------------

function autoDetectPreset(projectRoot: string): string {
  if (existsSync(join(projectRoot, "tsconfig.json"))) {
    return "typescript";
  }
  return "javascript";
}

// ---------------------------------------------------------------------------
// Command registration
// ---------------------------------------------------------------------------

/** Registers the `amble verify` command onto the given Commander program. */
export function registerVerifyCommand(program: Command): void {
  program
    .command("verify")
    .description("Run Tier 1 verification pipeline (lint, typecheck, tests) in parallel")
    .option("--project <path>", "Project root directory", ".")
    .option("--preset <name>", "Verifier preset: typescript | javascript | minimal")
    .option("--tier <tier>", "Risk tier label to include in report")
    .option("--json", "Output full VerificationReport as JSON")
    .option("--dry-run", "Print which verifiers would run without executing them")
    .action(async (options: {
      project: string;
      preset?: string;
      tier?: string;
      json?: boolean;
      dryRun?: boolean;
    }) => {
      const projectRoot = resolve(options.project ?? ".");
      const presetName = options.preset ?? autoDetectPreset(projectRoot);
      const tier = options.tier ?? "Standard";

      const preset = PRESETS[presetName];
      if (!preset) {
        console.error(`\n  Error: unknown preset "${presetName}". Available: ${Object.keys(PRESETS).join(", ")}\n`);
        process.exit(1);
      }

      // Attach cwd to each verifier
      const configs = preset.verifiers.map((v) => ({
        ...v,
        cwd: v.cwd ?? projectRoot,
      }));

      if (options.dryRun) {
        console.log(`\nAMBLE Verify — dry run\n`);
        console.log(`  Preset: ${presetName} — ${preset.description}`);
        console.log(`  Tier:   ${tier}`);
        console.log(`\n  Would run:\n`);
        for (const c of configs) {
          const cmd = [c.command, ...(c.args ?? [])].join(" ");
          console.log(`    ${pad(c.name, 12)} ${cmd}`);
        }
        console.log();
        return;
      }

      let report: VerificationReport;
      try {
        report = await runVerificationPipeline(configs, tier);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`\n  Error running verification: ${msg}\n`);
        process.exit(1);
      }

      if (options.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        printReport(report, projectRoot);
      }

      if (!report.passed) {
        process.exit(1);
      }
    });
}
