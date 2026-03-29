/**
 * `amble spec` subcommands: generate, list, show
 *
 * Assumes `amble init` already configured everything (provider, API key).
 * If API key is missing, tells user to re-run init — doesn't try to fix it here.
 */

import type { Command } from "commander";
import { join } from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { generateSpec } from "../../core/generate/generator.js";
import { extractFeaturesFromText } from "../../core/generate/file-extractor.js";
import {
  runWithRetry,
  detectConsecutiveFailures,
  estimateBatchCost,
  type BatchResult,
} from "../../core/generate/batch-resilience.js";
import { createGateway } from "../../core/llm/gateway.js";
import { loadConfig } from "../../core/config/loader.js";
import { writeSpecFiles } from "../../storage/file-writer.js";
import { readFeatureList, readFeature } from "../../storage/file-writer.js";
import { createFragment } from "../../storage/fragment.js";
import type { GenerationContext } from "../../core/interfaces/index.js";
import type { AmbleConfig } from "../../core/config/schema.js";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 40);
}

export function registerSpecCommands(program: Command): void {
  const spec = program
    .command("spec")
    .description("Manage specifications");

  // --- amble spec generate ---
  spec
    .command("generate")
    .description("Generate Gherkin specifications from plain English intent")
    .option("--intent <text>", "Feature intent (skip interactive prompt)")
    .option("--name <name>", "Feature name (auto-generated from intent if omitted)")
    .option("--file <path>", "Read requirements from file, extract and generate multiple features")
    .option("--dir <path>", "Project root directory", ".")
    .option("--offline", "Skip LLM, create template for manual editing")
    .option("--dry-run", "Estimate cost without generating")
    .option("--budget <amount>", "Max spend in USD for this command", parseFloat)
    .action(async (options: {
      intent?: string;
      name?: string;
      file?: string;
      dir: string;
      offline?: boolean;
      dryRun?: boolean;
      budget?: number;
    }) => {
      const projectRoot = options.dir;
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

      // --- Step 2: Check API key (init should have handled this) ---
      let useOffline = options.offline ?? false;

      if (!useOffline) {
        const gateway = createGateway(config);
        const available = await gateway.isAvailable();

        if (!available) {
          if (!isInteractive) {
            console.log("  No API key available. Using offline template.\n");
            useOffline = true;
          } else {
            const envVar = config.apiKeyEnv ?? "API_KEY";
            console.error(`\n  ⚠ No API key found (${envVar}).`);
            console.error(`  Run 'amble init' again to set up your API key,`);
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
      const ctx: GenerationContext = {
        userIntent: intent!,
        featureName,
      };

      console.log(`\n  Generating specs for: ${featureName}`);
      console.log(`  Intent: "${intent}"`);
      console.log(`  Mode: ${useOffline ? "offline (template)" : `${config.provider}/${config.model}`}\n`);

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

      // --- Step 5: Write files (with real edges and all node types) ---
      writeSpecFiles(specsDir, featureName, {
        gherkinSource: result.gherkinSource,
        contractYaml: generateContractYaml(result),
        fragment: createFragment(
          featureName,
          [...[result.feature], ...result.scenarios, ...result.steps, ...result.entities, ...result.constraints, ...result.interfaces],
          [...result.edges],
        ),
      });

      console.log(`  ✓ specs/${featureName}/${getBaseName(featureName)}.feature`);
      console.log(`  ✓ specs/${featureName}/contract.yaml`);
      console.log(`  ✓ specs/${featureName}/.amble/fragment.json`);
      console.log(`\n  ${result.scenarios.length} scenarios, ${result.steps.length} steps, ${result.entities.length} entities extracted.`);

      if (useOffline) {
        console.log(`\n  This is a template. Edit the .feature file to match your requirements.`);
        console.log(`  Run 'amble spec generate' with an API key for AI-powered generation.\n`);
      } else {
        console.log(`\n  Review: amble spec show ${featureName}\n`);
      }
    });

  // --- amble spec list ---
  spec
    .command("list")
    .description("List all features in the specs directory")
    .option("--dir <path>", "Project root directory", ".")
    .action((options: { dir: string }) => {
      const specsDir = join(options.dir, "specs");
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
    .action((feature: string, options: { dir: string }) => {
      const specsDir = join(options.dir, "specs");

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

function getBaseName(featureName: string): string {
  const parts = featureName.split("-");
  return parts[parts.length - 1] ?? featureName;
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

  // Mitigation 5: Batch cost estimation — warn before starting
  if (!useOffline) {
    const costEstimate = estimateBatchCost(extraction.features, gateway, options.budget);
    console.log(`\n  Estimated cost: $${costEstimate.totalEstimatedCostUsd.toFixed(4)} (~$${costEstimate.perFeatureCostUsd.toFixed(4)}/feature)`);

    if (costEstimate.exceedsBudget) {
      console.log(`  ⚠ Estimated cost exceeds budget ($${costEstimate.budgetLimit?.toFixed(2)})`);
    }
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

  // Generate each feature with resilience
  let successCount = 0;
  let failCount = 0;
  let fallbackCount = 0;
  const batchResults: BatchResult[] = [];
  const failedFeatures: Array<{ name: string; error: string }> = [];
  let switchedToOffline = false;

  for (const feature of extraction.features) {
    // Mitigation 3: Consecutive failure detection — switch remaining to offline
    if (!switchedToOffline && detectConsecutiveFailures(batchResults, 3)) {
      console.log(`\n  ⚠ 3 consecutive failures detected. Switching remaining features to offline templates.\n`);
      switchedToOffline = true;
    }

    const currentOffline = useOffline || switchedToOffline;

    const ctx: GenerationContext = {
      userIntent: feature.intent,
      featureName: feature.name,
    };

    // Mitigation 1 & 2: Retry with exponential backoff
    const retryResult = await runWithRetry(
      async () => {
        const r = await generateSpec(ctx, gateway, {
          offline: currentOffline,
          dryRun: options.dryRun,
          budget: options.budget,
        });
        if (!r.success) throw new Error(r.error);
        return r;
      },
      currentOffline ? 0 : 2,  // No retries for offline mode
      2000,
    );

    let result = retryResult.success ? retryResult.value : null;

    // Mitigation 4: Fallback to offline template if retries exhausted
    if (!result && !currentOffline) {
      console.log(`    Retries exhausted for ${feature.name}. Generating offline template...`);
      const fallbackResult = await generateSpec(ctx, gateway, {
        offline: true,
        dryRun: options.dryRun,
      });
      if (fallbackResult.success) {
        result = fallbackResult;
        fallbackCount++;
      }
    }

    if (!result) {
      const errorMsg = !retryResult.success ? retryResult.error : "Unknown error";
      console.log(`  ✗ ${feature.name} — ${errorMsg} (${retryResult.attempts} attempt(s))`);
      failCount++;
      failedFeatures.push({ name: feature.name, error: errorMsg });
      batchResults.push({ featureName: feature.name, success: false, error: errorMsg });
      continue;
    }

    // Write files
    try {
      writeSpecFiles(specsDir, feature.name, {
        gherkinSource: result.gherkinSource,
        contractYaml: generateContractYaml(result),
        fragment: createFragment(
          feature.name,
          [...[result.feature], ...result.scenarios, ...result.steps, ...result.entities, ...result.constraints, ...result.interfaces],
          [...result.edges],
        ),
      });
    } catch (writeError) {
      // Mitigation: File write error doesn't crash the batch
      const msg = writeError instanceof Error ? writeError.message : "Write error";
      console.log(`  ✗ ${feature.name} — file write failed: ${msg}`);
      failCount++;
      failedFeatures.push({ name: feature.name, error: `Write: ${msg}` });
      batchResults.push({ featureName: feature.name, success: false, error: msg });
      continue;
    }

    const modeLabel = (currentOffline || fallbackCount > 0) && result.gherkinSource.includes("OFFLINE MODE")
      ? " [offline template]"
      : "";
    console.log(`  ✓ ${feature.name} (${result.scenarios.length} scenarios, ${result.steps.length} steps, ${result.edges.length} edges)${modeLabel}`);
    successCount++;
    batchResults.push({ featureName: feature.name, success: true, fallbackUsed: currentOffline || fallbackCount > 0 });
  }

  // Batch summary
  console.log(`\n  ── Batch Summary ──`);
  console.log(`  ✓ Generated: ${successCount}`);
  if (fallbackCount > 0) console.log(`  ⚠ Offline fallbacks: ${fallbackCount}`);
  if (failCount > 0) {
    console.log(`  ✗ Failed: ${failCount}`);
    for (const f of failedFeatures) {
      console.log(`    - ${f.name}: ${f.error}`);
    }
    console.log(`\n  To retry failed features:`);
    for (const f of failedFeatures) {
      console.log(`    amble spec generate --intent "${f.name}" --name ${f.name}`);
    }
  }
  console.log(`\n  Run 'amble spec list' to see all features.\n`);
}
