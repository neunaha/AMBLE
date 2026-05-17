/**
 * `amble spec` subcommands: generate, list, show
 *
 * Assumes `amble init` already configured everything.
 * If claude -p is unavailable, tells user to re-run init — doesn't try to fix it here.
 *
 * Phase 3 additions:
 *   - After a successful write, classify the feature and persist to classifications.json
 *   - After a successful write, run SNF checks and surface violations as warnings
 *   Both are non-blocking for "warning" severity; definitive "error" violations
 *   are shown but do not roll back an already-committed write (they guide iteration).
 */

import type { Command } from "commander";
import { join } from "node:path";
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { generateSpec } from "../../core/generate/generator.js";
import { buildPrompt } from "../../core/generate/prompts.js";
import { extractFeaturesFromText } from "../../core/generate/file-extractor.js";
import { readProjectIntent } from "../../core/generate/intent.js";
import { createGateway } from "../../core/llm/gateway.js";
import { resolveClaudeBin } from "../../core/llm/claude-bin.js";
import { loadConfig } from "../../core/config/loader.js";
import { readFeatureList, readFeature } from "../../storage/file-writer.js";
import { createFragment } from "../../storage/fragment.js";
import { createChangeSet } from "../../core/saci/change-set.js";
import { createAtomicWriter } from "../../core/saci/atomic-writer.js";
import { createConsistencyChecker } from "../../core/saci/consistency-checker.js";
import { createSpecGraphBuilder } from "../../core/graph/spec-graph.js";
import type { GenerationContext } from "../../core/interfaces/index.js";
import type { AmbleConfig } from "../../core/config/schema.js";
import { slugify, getBaseName } from "../../utils/strings.js";
import { resolveProjectDir } from "../resolve-project.js";
// Phase 3: governance classification + SNF quality gate
import { classifyFragment } from "../../core/govern/classifier.js";
import { upsertClassification } from "../../storage/classifications-writer.js";
import { checkSNF } from "../../core/snf/checker.js";
import { registerValidateCommand } from "./validate.js";
import { registerSpecSyncSubcommand } from "./sync.js";

export function registerSpecCommands(program: Command): void {
  const spec = program
    .command("spec")
    .description("Manage specifications");

  // Register Phase 3 validate subcommand under `spec`
  registerValidateCommand(spec);
  // Register sync as `amble spec sync` alias
  registerSpecSyncSubcommand(spec);

  // --- amble spec generate ---
  spec
    .command("generate")
    .description("Generate Gherkin specifications from plain English intent")
    .option("--intent <text>", "Feature intent (skip interactive prompt)")
    .option("--name <name>", "Feature name (auto-generated from intent if omitted)")
    .option("--file <path>", "Read requirements from file, extract and generate multiple features")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--offline", "Skip LLM, create template for manual editing")
    .option("--dry-run", "Estimate cost without generating")
    .option("--budget <amount>", "Max spend in USD for this command", parseFloat)
    .action(async (options: {
      intent?: string;
      name?: string;
      file?: string;
      dir: string;
      project?: string;
      offline?: boolean;
      dryRun?: boolean;
      budget?: number;
    }) => {
      const projectRoot = resolveProjectDir(options);
      const specsDir = join(projectRoot, "specs");
      const isInteractive = process.stdin.isTTY === true;

      // --- Step 1: Load config (init must have been run) ---
      let config: AmbleConfig;
      try {
        config = loadConfig(projectRoot);
      } catch {
        console.error("\n  Error: AMBLE not initialized. Run 'amble init' first.\n");
        process.exitCode = 1;
        return;
      }

      // --- Step 2: Verify Claude Code CLI is reachable ---
      let useOffline = options.offline ?? false;

      if (!useOffline) {
        const gateway = createGateway(config);
        const available = await gateway.isAvailable();

        if (!available) {
          if (!isInteractive) {
            console.log("  Claude Code CLI not available. Using offline template.\n");
            useOffline = true;
          } else {
            console.error(`\n  ⚠ Claude Code CLI not found.`);
            console.error(`  Install Claude Code: https://docs.claude.com/claude-code`);
            console.error(`  or use: amble spec generate --offline\n`);
            process.exitCode = 1;
            return;
          }
        }
      }

      // Create gateway (used by both file-based and single generation)
      const gateway = createGateway(config);

      // --- Step 3: File-based batch generation ---
      if (options.file) {
        await handleFileGeneration(options.file, specsDir, gateway, useOffline, options);
        return;
      }

      // --- Step 4: Get intent (interactive: ask how to provide requirements) ---
      let intent = options.intent;
      let featureName = options.name;

      if (!intent && !isInteractive) {
        console.error("\n  Error: --intent and --name required in non-interactive mode.\n");
        process.exitCode = 1;
        return;
      }

      if (!intent && isInteractive) {
        try {
          const { input, select } = await import("@inquirer/prompts");

          console.log("\n  Let's create a specification for your feature.\n");

          const inputMethod = await select({
            message: "How would you like to provide requirements?",
            choices: [
              { name: "Describe in CLI (type it now)", value: "describe" },
              { name: "Load from a file (requirements doc, PRD, etc.)", value: "file" },
            ],
          });

          if (inputMethod === "file") {
            const filePath = await input({
              message: "Path to requirements file:",
              validate: (v) => {
                if (!v.trim()) return "Please enter a file path";
                if (!existsSync(v.trim())) return `File not found: ${v.trim()}`;
                return true;
              },
            });
            await handleFileGeneration(filePath.trim(), specsDir, gateway, useOffline, options);
            return;
          }

          // Describe in CLI
          intent = await input({
            message: "What should this feature do? (describe in plain English)",
            validate: (v) => v.trim().length > 0 || "Please describe what the feature should do",
          });

          if (!featureName) {
            const suggested = slugify(intent);
            featureName = await input({
              message: "Feature name:",
              default: suggested,
              validate: (v) =>
                /^[a-z][a-z0-9-]*$/.test(v) || "Use lowercase with hyphens (e.g., user-login)",
            });
          }
        } catch (error) {
          if ((error as Error)?.name === "ExitPromptError") {
            console.log("\n  Cancelled.\n");
            return;
          }
          console.error("  Error: Interactive prompts failed. Use --intent and --name flags.\n");
          process.exitCode = 1;
          return;
        }
      }

      if (!featureName) {
        featureName = slugify(intent ?? "unnamed-feature");
      }

      // --- Step 5: Generate single feature ---
      const projectIntent = readProjectIntent(specsDir);
      const ctx: GenerationContext = {
        userIntent: intent!,
        featureName,
        ...(projectIntent !== null ? { projectContext: projectIntent } : {}),
      };

      console.log(`\n  Generating specs for: ${featureName}`);
      console.log(`  Intent: "${intent}"`);
      console.log(`  Mode: ${useOffline ? "offline (template)" : "claude"}`);
      if (!useOffline) {
        const resolved = resolveClaudeBin(specsDir);
        console.log(`  Binary: ${resolved.bin}   [source: ${resolved.source}]`);
      }
      console.log("");

      // dry-run: print the assembled prompt and exit — do NOT call the LLM or parser
      if (options.dryRun) {
        const messages = buildPrompt(ctx);
        const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";
        const userMsg = messages.find((m) => m.role === "user")?.content ?? "";
        if (!useOffline) {
          const resolved = resolveClaudeBin(specsDir);
          console.log(`Will spawn: ${resolved.bin} -p --output-format json   [bin source: ${resolved.source}]\n`);
        }
        console.log("=== [dry-run] LLM prompt that would be sent ===\n");
        console.log("--- SYSTEM ---");
        console.log(systemMsg);
        console.log("\n--- USER ---");
        console.log(userMsg);
        console.log("\n=== end dry-run ===\n");
        return;
      }

      const result = await generateSpec(ctx, gateway, {
        offline: useOffline,
        dryRun: options.dryRun,
        budget: options.budget,
      });

      if (!result.success) {
        console.error(`  Error: ${result.error}\n`);
        process.exitCode = 1;
        return;
      }

      // --- Step 5: Write files via AtomicWriter (validates before writing fragment.json) ---
      const fragment = createFragment(
        featureName,
        [...[result.feature], ...result.scenarios, ...result.steps, ...result.entities, ...result.constraints, ...result.interfaces],
        [...result.edges],
        [],
        result.gherkinSource,
      );

      const changeSet = createChangeSet([{ featureName, fragment }]);
      const atomicWriter = createAtomicWriter();
      const checker = createConsistencyChecker();
      const writeResult = await atomicWriter.write(
        specsDir,
        changeSet,
        (frags) => createSpecGraphBuilder().addFragments(frags).build(),
        checker,
      );

      if (!writeResult.success) {
        const errors = writeResult.validationResults.filter((r) => !r.valid && r.severity === "error");
        console.error(`\n  Validation failed:\n`);
        for (const e of errors) {
          console.error(`    [${e.source}] ${e.message}`);
        }
        process.exitCode = 1;
        return;
      }

      // Write .feature and contract.yaml (AtomicWriter only handles fragment.json)
      const featureDir = join(specsDir, featureName);
      mkdirSync(featureDir, { recursive: true });
      writeFileSync(join(featureDir, `${getBaseName(featureName)}.feature`), result.gherkinSource, "utf-8");
      writeFileSync(join(featureDir, "contract.yaml"), generateContractYaml(result), "utf-8");

      console.log(`  ✓ specs/${featureName}/${getBaseName(featureName)}.feature`);
      console.log(`  ✓ specs/${featureName}/contract.yaml`);
      console.log(`  ✓ specs/${featureName}/.amble/fragment.json`);
      console.log(`\n  ${result.scenarios.length} scenarios, ${result.steps.length} steps, ${result.entities.length} entities extracted.`);

      // --- Phase 3: Governance classification ---
      const classification = classifyFragment(fragment);
      upsertClassification(specsDir, featureName, classification);
      const tierEmoji = { Critical: "🔴", Important: "🟡", Standard: "🟢", Routine: "⚪" }[classification.tier] ?? "•";
      console.log(`\n  ${tierEmoji} Risk tier: ${classification.tier} (confidence: ${Math.round(classification.confidence * 100)}%)`);
      if (classification.reasons.length > 0) {
        console.log(`     Reasons: ${classification.reasons.slice(0, 2).join(", ")}`);
      }

      // --- Phase 3: SNF quality check ---
      const snfResult = checkSNF(fragment);
      if (snfResult.violations.length > 0) {
        const errors = snfResult.violations.filter((v) => v.definitive && (v.type === "1SNF" || v.type === "BCSF"));
        const warnings = snfResult.violations.filter((v) => !errors.includes(v));
        if (errors.length > 0) {
          console.log(`\n  ⚠ SNF Issues (${errors.length} error${errors.length > 1 ? "s" : ""}, ${warnings.length} warning${warnings.length !== 1 ? "s" : ""}):`);
          for (const e of errors) {
            console.log(`    [${e.type}] ${e.message}`);
            console.log(`    → ${e.suggestion}`);
          }
        }
        if (warnings.length > 0 && errors.length === 0) {
          console.log(`\n  ℹ SNF Warnings (${warnings.length}): run 'amble spec validate --feature ${featureName}' for details.`);
        }
      } else {
        console.log(`  ✓ SNF: all normal forms satisfied`);
      }

      if (useOffline) {
        console.log(`\n  This is a template. Edit the .feature file to match your requirements.`);
        console.log(`  Run 'amble spec generate' without --offline to use the claude binary for AI generation.\n`);
      } else {
        console.log(`\n  Review: amble spec show ${featureName}\n`);
      }
    });

  // --- amble spec list ---
  spec
    .command("list")
    .description("List all features in the specs directory")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .action((options: { dir: string; project?: string }) => {
      const specsDir = join(resolveProjectDir(options), "specs");
      const features = readFeatureList(specsDir);

      if (features.length === 0) {
        console.log("\n  No features found. Run 'amble spec generate' to create one.\n");
        return;
      }

      console.log(`\n  Features (${features.length}):\n`);
      for (const f of features) {
        console.log(`    ${f}`);
      }
      console.log();
    });

  // --- amble spec show ---
  spec
    .command("show <feature>")
    .description("Display a feature's Gherkin specification")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .action((feature: string, options: { dir: string; project?: string }) => {
      const specsDir = join(resolveProjectDir(options), "specs");

      try {
        const content = readFeature(specsDir, feature);
        console.log(`\n${content}\n`);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Unknown error";
        console.error(`  Error: ${msg}`);

        const available = readFeatureList(specsDir);
        if (available.length > 0) {
          console.log(`\n  Available features: ${available.join(", ")}\n`);
        }
        process.exitCode = 1;
      }
    });
}

function generateContractYaml(result: { feature: { name: string }; scenarios: readonly { name: string }[] }): string {
  const lines = [
    `feature: ${result.feature.name}`,
    `scenarios:`,
    ...result.scenarios.map((s) => `  - ${s.name}`),
    `generated: ${new Date().toISOString().split("T")[0]}`,
    "",
  ];
  return lines.join("\n");
}

// --- File-based batch generation ---

async function readFileContent(filePath: string): Promise<string> {
  const ext = filePath.toLowerCase().split(".").pop() ?? "";

  if (ext === "pdf") {
    // Import pdf-parse/lib/pdf-parse.js directly to skip the broken self-test in index.js
    const mod = await import("pdf-parse/lib/pdf-parse.js");
    const pdfParse = (mod as { default?: (buf: Buffer) => Promise<{ text: string }> }).default
      ?? (mod as unknown as (buf: Buffer) => Promise<{ text: string }>);
    const buffer = readFileSync(filePath);
    const data = await pdfParse(buffer);
    return data.text;
  }

  // Text-based formats: .md, .txt, .doc (plain text), .yaml, .json, etc.
  const SUPPORTED_TEXT = ["md", "txt", "yaml", "yml", "json", "csv", "rst", "adoc", "html", "xml"];
  if (!SUPPORTED_TEXT.includes(ext) && ext !== "") {
    console.log(`  ⚠ Unknown file type ".${ext}" — reading as plain text.\n`);
  }

  return readFileSync(filePath, "utf-8");
}

async function handleFileGeneration(
  filePath: string,
  specsDir: string,
  gateway: ReturnType<typeof createGateway>,
  useOffline: boolean,
  options: { dryRun?: boolean; budget?: number },
): Promise<void> {
  if (!existsSync(filePath)) {
    console.error(`\n  Error: File not found: ${filePath}\n`);
    process.exitCode = 1;
    return;
  }

  console.log(`\n  Reading: ${filePath}`);

  let fileContent: string;
  try {
    fileContent = await readFileContent(filePath);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error(`  Error reading file: ${msg}\n`);
    process.exitCode = 1;
    return;
  }

  if (!fileContent.trim()) {
    console.error("  Error: No text content extracted from file.\n");
    process.exitCode = 1;
    return;
  }

  console.log(`  Extracted ${fileContent.length.toLocaleString()} characters of text.`);
  console.log(`  Extracting features...\n`);

  const extraction = await extractFeaturesFromText(fileContent, gateway);

  if (extraction.success && extraction.truncated) {
    console.warn("  ⚠ Document was very large and was truncated before extraction.");
    console.warn("    For best results, split into smaller documents.\n");
  }

  if (!extraction.success) {
    console.error(`  Error extracting features: ${extraction.error}\n`);
    process.exitCode = 1;
    return;
  }

  console.log(`  Found ${extraction.features.length} feature(s):\n`);
  for (let i = 0; i < extraction.features.length; i++) {
    const f = extraction.features[i]!;
    console.log(`    ${i + 1}. ${f.name} — ${f.intent}`);
  }

  // Confirm with user if interactive
  if (process.stdin.isTTY) {
    try {
      const { confirm } = await import("@inquirer/prompts");
      const proceed = await confirm({
        message: `Generate specs for all ${extraction.features.length} features?`,
        default: true,
      });
      if (!proceed) {
        console.log("\n  Cancelled.\n");
        return;
      }
    } catch {
      // Non-interactive or cancelled — proceed
    }
  }

  console.log();

  // Generate each feature
  let successCount = 0;
  let failCount = 0;

  for (const feature of extraction.features) {
    const ctx: GenerationContext = {
      userIntent: feature.intent,
      featureName: feature.name,
    };

    const result = await generateSpec(ctx, gateway, {
      offline: useOffline,
      dryRun: options.dryRun,
      budget: options.budget,
    });

    if (!result.success) {
      console.log(`  ✗ ${feature.name} — ${result.error}`);
      failCount++;
      continue;
    }

    const fragment = createFragment(
      feature.name,
      [...[result.feature], ...result.scenarios, ...result.steps, ...result.entities, ...result.constraints, ...result.interfaces],
      [...result.edges],
      [],
      result.gherkinSource,
    );

    const changeSet = createChangeSet([{ featureName: feature.name, fragment }]);
    const atomicWriter = createAtomicWriter();
    const checker = createConsistencyChecker();
    const writeResult = await atomicWriter.write(
      specsDir,
      changeSet,
      (frags) => createSpecGraphBuilder().addFragments(frags).build(),
      checker,
    );

    if (!writeResult.success) {
      const errors = writeResult.validationResults.filter((r) => !r.valid && r.severity === "error");
      const errMsg = errors.map((e) => e.message).join("; ");
      console.log(`  ✗ ${feature.name} — validation failed: ${errMsg}`);
      failCount++;
      continue;
    }

    const featureDir = join(specsDir, feature.name);
    mkdirSync(featureDir, { recursive: true });
    writeFileSync(join(featureDir, `${getBaseName(feature.name)}.feature`), result.gherkinSource, "utf-8");
    writeFileSync(join(featureDir, "contract.yaml"), generateContractYaml(result), "utf-8");

    // Phase 3: classify and SNF-check each generated feature
    const classification = classifyFragment(fragment);
    upsertClassification(specsDir, feature.name, classification);
    const snfResult = checkSNF(fragment);
    const snfSummary = snfResult.violations.length === 0
      ? "✓ SNF"
      : `⚠ ${snfResult.violations.length} SNF issue(s)`;
    const tierEmoji = { Critical: "🔴", Important: "🟡", Standard: "🟢", Routine: "⚪" }[classification.tier] ?? "•";
    console.log(`  ✓ ${feature.name} (${result.scenarios.length} scenarios, ${result.edges.length} edges) ${tierEmoji}${classification.tier} | ${snfSummary}`);
    successCount++;
  }

  console.log(`\n  Done: ${successCount} generated, ${failCount} failed.`);
  console.log(`  Run 'amble spec list' to see all features.\n`);
}
