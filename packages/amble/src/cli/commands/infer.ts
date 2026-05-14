/**
 * `amble spec infer [dir]` — generate Gherkin specs from existing source code.
 *
 * Usage:
 *   amble spec infer [dir]
 *   amble spec infer src/ --dir . --ext ts,js --offline
 *   amble spec infer --project myapp --dry-run
 */

import type { Command } from "commander";
import { join, resolve } from "node:path";
import { createGateway } from "../../core/llm/gateway.js";
import { loadConfig } from "../../core/config/loader.js";
import { resolveProjectDir } from "../resolve-project.js";
import { inferSpecs } from "../../core/infer/infer-engine.js";
import type { LLMGateway, LLMCostEstimate, LLMResponse } from "../../core/interfaces/index.js";
import type { LLMProvider } from "../../core/interfaces/llm-gateway.js";

const DEFAULT_EXT = "ts,js";

/** Noop gateway used when offline — inferSpecs never calls it in that mode. */
function makeNoopGateway(): LLMGateway {
  return {
    async chat(): Promise<LLMResponse> {
      throw new Error("Gateway not available in offline mode");
    },
    estimateCost(): LLMCostEstimate {
      return { estimatedInputTokens: 0, estimatedOutputTokens: 0, estimatedCostUsd: 0 };
    },
    async isAvailable(): Promise<boolean> { return false; },
    getProvider(): LLMProvider { return "anthropic"; },
    getTotalSpend(): number { return 0; },
  };
}

export function registerInferCommand(program: Command): void {
  // Attach under the existing `spec` command (registered by registerSpecCommands).
  // Falls back to creating `spec` if called before registerSpecCommands (e.g. in tests).
  const spec =
    program.commands.find((c) => c.name() === "spec") ??
    program.command("spec").description("Manage specifications");

  spec
    .command("infer [dir]")
    .description("Generate Gherkin specs from existing source code (reverse flow)")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--dir <path>", "Project root directory (for config + specs output)", ".")
    .option("--ext <exts>", "File extensions to scan (comma-separated)", DEFAULT_EXT)
    .option("--offline", "Generate template stubs without LLM")
    .option("--dry-run", "Show what would be inferred without writing files")
    .option("--overwrite", "Overwrite existing .feature files")
    .action(async (
      scanDirArg: string | undefined,
      options: {
        project?: string;
        dir: string;
        ext: string;
        offline?: boolean;
        dryRun?: boolean;
        overwrite?: boolean;
      },
    ) => {
      const projectRoot = resolveProjectDir(options);
      const scanDir = scanDirArg !== undefined ? resolve(scanDirArg) : projectRoot;
      const specsDir = join(projectRoot, "specs");

      const extensions = options.ext
        .split(",")
        .map((e) => e.trim())
        .filter((e) => e.length > 0);

      let useOffline = options.offline ?? false;
      let gateway: LLMGateway;

      if (!useOffline) {
        try {
          const config = loadConfig(projectRoot);
          gateway = createGateway(config);
          const available = await gateway.isAvailable();
          if (!available) {
            console.log("  Claude Code CLI not available. Using offline template.\n");
            useOffline = true;
            gateway = makeNoopGateway();
          }
        } catch {
          console.log("  AMBLE not initialized — using offline template. Run 'amble init' to enable AI.\n");
          useOffline = true;
          gateway = makeNoopGateway();
        }
      } else {
        gateway = makeNoopGateway();
      }

      if (options.dryRun) {
        console.log("\n  [dry-run] Scanning without writing files.\n");
      }

      console.log(`  Scanning: ${scanDir}`);
      console.log(`  Extensions: ${extensions.join(", ")}`);
      console.log(`  Mode: ${useOffline ? "offline (template)" : "AI-powered"}\n`);

      const summary = await inferSpecs(scanDir, gateway, {
        extensions,
        offline: useOffline,
        dryRun: options.dryRun ?? false,
        overwrite: options.overwrite ?? false,
        specsDir,
      });

      if (summary.results.length === 0 && summary.sourceFileCount === 0) {
        console.log(`  No source files found in ${scanDir} with extensions: ${extensions.join(", ")}\n`);
        return;
      }

      for (const result of summary.results) {
        const status = options.dryRun ? "[dry-run]" : "✓";
        console.log(`  ${status} ${result.featureName} (${result.sourceFiles.length} file(s))`);
      }

      if (summary.errors.length > 0) {
        console.log("\n  Errors:");
        for (const err of summary.errors) {
          console.log(`    ✗ ${err}`);
        }
      }

      console.log(
        `\n  Inferred ${summary.results.length} feature(s) from ${summary.sourceFileCount} source file(s).\n`,
      );
    });
}
