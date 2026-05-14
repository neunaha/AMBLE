/**
 * `amble review <file>` — adversarial code review linked to spec.
 *
 * EXIT CODES:
 *   0 — review passed (no critical/high severity issues)
 *   1 — review failed (one or more critical/high issues found)
 *       or the file could not be read
 */

import type { Command } from "commander";
import { resolve, join } from "node:path";
import { resolveProjectDir } from "../resolve-project.js";
import { loadConfig } from "../../core/config/loader.js";
import { createGateway } from "../../core/llm/gateway.js";
import { reviewFile } from "../../core/review/engine.js";
import type { ReviewIssue, ReviewResult } from "../../core/review/engine.js";
import type { RiskTier } from "../../core/govern/rules.js";
import { createAuditLogger } from "../../core/observe/audit-logger.js";

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const TIER_BADGE: Record<RiskTier, string> = {
  Critical:  "[CRITICAL ]",
  Important: "[IMPORTANT]",
  Standard:  "[STANDARD ]",
  Routine:   "[ROUTINE  ]",
};

const SEVERITY_LABEL: Record<ReviewIssue["severity"], string> = {
  critical: "CRITICAL",
  high:     "HIGH    ",
  medium:   "MEDIUM  ",
  low:      "LOW     ",
};

function printResult(result: ReviewResult): void {
  const status = result.passed ? "PASSED" : "FAILED";
  console.log(`\n  amble review — ${result.file}`);
  console.log(`  Tier:   ${TIER_BADGE[result.tier]}`);
  if (result.feature) {
    console.log(`  Spec:   ${result.feature}`);
  }
  console.log(`  Status: ${status}`);

  if (result.issues.length > 0) {
    console.log(`\n  Issues (${result.issues.length}):\n`);
    for (const issue of result.issues) {
      const loc = issue.line !== undefined ? ` (line ${issue.line})` : "";
      console.log(`    [${SEVERITY_LABEL[issue.severity]}] ${issue.category}${loc}`);
      console.log(`      ${issue.description}`);
    }
  }

  if (result.suggestions.length > 0) {
    console.log(`\n  Suggestions:\n`);
    for (const s of result.suggestions) {
      console.log(`    - ${s}`);
    }
  }

  console.log();
}

// ---------------------------------------------------------------------------
// Command registration
// ---------------------------------------------------------------------------

export function registerReviewCommand(program: Command): void {
  program
    .command("review <file>")
    .description("Adversarial code review linked to specification")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--offline", "Skip LLM calls and return a mock result")
    .option("--dry-run", "Estimate cost without calling LLM")
    .option("--budget <number>", "Max spend in USD for this review", parseFloat)
    .action(async (
      file: string,
      options: {
        dir: string;
        project?: string;
        offline?: boolean;
        dryRun?: boolean;
        budget?: number;
      },
    ) => {
      const projectRoot = resolveProjectDir(options);
      const resolvedFile = resolve(file);

      // Load config (only required for online reviews)
      let gateway;
      try {
        const config = loadConfig(projectRoot);
        gateway = createGateway({
          provider: config.provider,
          model: config.model,
          apiKey: config.apiKey,
          apiKeyEnv: config.apiKeyEnv,
          ollamaUrl: config.ollamaUrl,
          budget: config.budget
            ? { maxPerSession: config.budget.maxPerSession }
            : undefined,
        });
      } catch (err) {
        if (!options.offline) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`\n  Error: ${msg}\n`);
          process.exit(1);
        }
        // Offline: use a stub gateway (no API calls will be made)
        gateway = createGateway({ provider: "anthropic", model: "claude-sonnet-4-6" });
      }

      let result: ReviewResult;
      try {
        result = await reviewFile(resolvedFile, gateway, {
          offline: options.offline,
          dryRun: options.dryRun,
          budget: options.budget,
          projectRoot,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`\n  Error running review: ${msg}\n`);
        process.exit(1);
      }

      // Emit audit event (fire-and-forget — never crashes the review op)
      createAuditLogger(projectRoot).log({
        operation: "review",
        file: resolvedFile,
        feature: result.feature,
        duration_ms: 0,
        success: result.passed,
        metadata: {
          tier: result.tier,
          issues_count: result.issues.length,
          linked: result.feature !== undefined,
        },
      });

      printResult(result);

      if (!result.passed) {
        process.exit(1);
      }
    });
}
