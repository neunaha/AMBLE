/**
 * `amble classify` command — governance risk-tier classification.
 *
 * PURPOSE:
 *   Classifies one or all features into risk tiers (Critical/Important/Standard/Routine).
 *   Results are persisted to specs/.amble/classifications.json and displayed in
 *   the visualizer as tier badges.
 *
 * SUBCOMMANDS:
 *   amble classify --feature <name>   — classify a single feature
 *   amble classify --all              — classify all features in the project
 *   amble classify show               — display the current classifications index
 *
 * OPTIONS:
 *   --dir <path>      Project root directory (default: .)
 *   --project <name>  Registered project name (alternative to --dir)
 *   --json            Output results as JSON (useful for piping/scripting)
 *
 * WIRING:
 *   Reads fragment.json files from disk, runs classifyFragment(), writes classifications.json.
 *   Classification also runs automatically on 'amble spec generate'.
 *   This command is for bulk re-classification or inspecting existing results.
 */

import type { Command } from "commander";
import { join } from "node:path";
import { resolveProjectDir } from "../resolve-project.js";
import { readFeatureList } from "../../storage/file-writer.js";
import { readFragment } from "../../storage/fragment-reader.js";
import { classifyFragment, classifyAll } from "../../core/govern/classifier.js";
import {
  writeClassifications,
  readClassifications,
  upsertClassification,
} from "../../storage/classifications-writer.js";
import type { RiskTier } from "../../core/govern/rules.js";
import { createAuditLogger } from "../../core/observe/audit-logger.js";

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const TIER_EMOJI: Record<RiskTier, string> = {
  Critical: "🔴",
  Important: "🟡",
  Standard: "🟢",
  Routine: "⚪",
};

const TIER_COLOR_LABEL: Record<RiskTier, string> = {
  Critical: "Critical  ",
  Important: "Important ",
  Standard: "Standard  ",
  Routine:  "Routine   ",
};

function confidenceBar(confidence: number): string {
  const filled = Math.round(confidence * 10);
  return "█".repeat(filled) + "░".repeat(10 - filled);
}

// ---------------------------------------------------------------------------
// Command registration
// ---------------------------------------------------------------------------

export function registerClassifyCommand(program: Command): void {
  const classify = program
    .command("classify")
    .description("Classify feature risk tiers (Critical / Important / Standard / Routine)")
    .option("--feature <name>", "Classify a single feature by name")
    .option("--all", "Classify all features in the project")
    .option("--show", "Display the stored classifications index without re-running")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--json", "Output results as JSON");

  classify.action(async (options: {
    feature?: string;
    all?: boolean;
    show?: boolean;
    dir: string;
    project?: string;
    json?: boolean;
  }) => {
    const projectRoot = resolveProjectDir(options);
    const specsDir = join(projectRoot, "specs");

    // --- amble classify --show ---
    if (options.show) {
      const index = readClassifications(specsDir);
      if (!index) {
        console.log("\n  No classifications index found. Run 'amble classify --all' first.\n");
        process.exitCode = 1;
        return;
      }

      if (options.json) {
        console.log(JSON.stringify(index, null, 2));
        return;
      }

      const entries = Object.entries(index.classifications);
      if (entries.length === 0) {
        console.log("\n  Classifications index is empty.\n");
        return;
      }

      console.log(`\n  Classifications (${entries.length} features) — generated ${index.generatedAt.split("T")[0]}:\n`);

      // Group by tier for a cleaner view
      const byTier: Record<RiskTier, string[]> = { Critical: [], Important: [], Standard: [], Routine: [] };
      for (const [name, result] of entries) {
        byTier[result.tier].push(name);
      }

      for (const tier of ["Critical", "Important", "Standard", "Routine"] as RiskTier[]) {
        const features = byTier[tier];
        if (features.length === 0) continue;
        console.log(`  ${TIER_EMOJI[tier]} ${TIER_COLOR_LABEL[tier]} (${features.length}):`);
        for (const name of features) {
          const r = index.classifications[name]!;
          console.log(`    ${name}`);
          console.log(`      Confidence: ${confidenceBar(r.confidence)} ${Math.round(r.confidence * 100)}%`);
          if (r.reasons.length > 0) {
            console.log(`      Reasons:    ${r.reasons.slice(0, 2).join(", ")}`);
          }
        }
        console.log();
      }
      return;
    }

    // --- amble classify --feature <name> ---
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

      const result = classifyFragment(fragment);
      upsertClassification(specsDir, options.feature, result);

      // Emit audit event (fire-and-forget)
      createAuditLogger(projectRoot).log({
        operation: "classify",
        feature: options.feature,
        duration_ms: 0,
        success: true,
        metadata: { tier: result.tier, confidence: result.confidence },
      });

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }

      console.log(`\n  Feature: ${options.feature}`);
      console.log(`  ${TIER_EMOJI[result.tier]} Risk Tier: ${result.tier}`);
      console.log(`  Confidence: ${confidenceBar(result.confidence)} ${Math.round(result.confidence * 100)}%`);
      if (result.reasons.length > 0) {
        console.log(`  Reasons:`);
        for (const r of result.reasons) {
          console.log(`    - ${r}`);
        }
      }
      if (result.matchedKeywords.length > 0) {
        console.log(`  Matched keywords: ${result.matchedKeywords.slice(0, 8).join(", ")}`);
      }
      console.log(`\n  ✓ Saved to specs/.amble/classifications.json\n`);
      return;
    }

    // --- amble classify --all ---
    if (options.all) {
      const featureNames = readFeatureList(specsDir);
      if (featureNames.length === 0) {
        console.log("\n  No features found. Run 'amble spec generate' first.\n");
        process.exitCode = 1;
        return;
      }

      console.log(`\n  Classifying ${featureNames.length} feature(s)...\n`);

      const fragments = [];
      const skipped: string[] = [];

      for (const name of featureNames) {
        try {
          fragments.push(readFragment(specsDir, name));
        } catch {
          skipped.push(name);
        }
      }

      if (skipped.length > 0) {
        console.log(`  ⚠ Skipped ${skipped.length} feature(s) with missing fragments: ${skipped.join(", ")}`);
        console.log(`  Run 'amble graph rebuild' to regenerate missing fragments.\n`);
      }

      const results = classifyAll(fragments);
      writeClassifications(specsDir, results);

      if (options.json) {
        const out: Record<string, unknown> = {};
        for (const [name, r] of results) {
          out[name] = r;
        }
        console.log(JSON.stringify(out, null, 2));
        return;
      }

      // Summary table
      const counts: Record<RiskTier, number> = { Critical: 0, Important: 0, Standard: 0, Routine: 0 };
      for (const r of results.values()) {
        counts[r.tier]++;
      }

      console.log(`  Results:\n`);
      console.log(`    ${TIER_EMOJI["Critical"]} Critical:  ${counts["Critical"]} feature(s)`);
      console.log(`    ${TIER_EMOJI["Important"]} Important: ${counts["Important"]} feature(s)`);
      console.log(`    ${TIER_EMOJI["Standard"]} Standard:  ${counts["Standard"]} feature(s)`);
      console.log(`    ${TIER_EMOJI["Routine"]} Routine:   ${counts["Routine"]} feature(s)`);
      console.log();

      // List Critical features prominently
      if (counts["Critical"] > 0) {
        console.log(`  ${TIER_EMOJI["Critical"]} Critical features (require adversarial review in Phase 4):`);
        for (const [name, r] of results) {
          if (r.tier === "Critical") {
            console.log(`    - ${name}: ${r.reasons.slice(0, 2).join(", ")}`);
          }
        }
        console.log();
      }

      console.log(`  ✓ Saved to specs/.amble/classifications.json`);
      console.log(`  Run 'amble classify --show' to view detailed results.\n`);
      return;
    }

    // No option provided — default to --all
    const featureNames = readFeatureList(specsDir);
    if (featureNames.length === 0) {
      console.log("\n  No features found. Run 'amble spec infer' or 'amble spec generate' first.\n");
      process.exitCode = 1;
      return;
    }

    console.log(`\n  Classifying ${featureNames.length} feature(s)...\n`);

    const fragments = [];
    const skipped: string[] = [];

    for (const name of featureNames) {
      try {
        fragments.push(readFragment(specsDir, name));
      } catch {
        skipped.push(name);
      }
    }

    if (skipped.length > 0) {
      console.log(`  ⚠ Skipped ${skipped.length} feature(s) with missing fragments: ${skipped.join(", ")}`);
    }

    const results = classifyAll(fragments);
    writeClassifications(specsDir, results);

    if (options.json) {
      const out: Record<string, unknown> = {};
      for (const [name, r] of results) {
        out[name] = r;
      }
      console.log(JSON.stringify(out, null, 2));
      return;
    }

    const counts: Record<RiskTier, number> = { Critical: 0, Important: 0, Standard: 0, Routine: 0 };
    for (const r of results.values()) {
      counts[r.tier]++;
    }

    console.log(`  Results:\n`);
    console.log(`    ${TIER_EMOJI["Critical"]} Critical:  ${counts["Critical"]} feature(s)`);
    console.log(`    ${TIER_EMOJI["Important"]} Important: ${counts["Important"]} feature(s)`);
    console.log(`    ${TIER_EMOJI["Standard"]} Standard:  ${counts["Standard"]} feature(s)`);
    console.log(`    ${TIER_EMOJI["Routine"]} Routine:   ${counts["Routine"]} feature(s)`);
    console.log();
    console.log(`  ✓ Saved to specs/.amble/classifications.json`);
    console.log(`  Run 'amble classify --show' to view detailed results.\n`);
  });
}
