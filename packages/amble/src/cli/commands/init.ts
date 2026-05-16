/**
 * `amble init` — Menu-driven project setup:
 *
 * 1. Show project menu: existing projects by name OR create new
 * 2. New project: ask name → MVI checklist → verify Claude Code CLI → register
 * 3. Existing project: set working directory, confirm ready
 *
 * By the time init is done, EVERYTHING is configured.
 */

import type { Command } from "commander";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { homedir } from "node:os";
import { stringify as toYaml } from "yaml";
import { getDefaultConfig } from "../../core/config/loader.js";
import { createGateway } from "../../core/llm/gateway.js";
import { createRegistry } from "../../core/registry/registry.js";

export function registerInitCommand(program: Command): void {
  program
    .command("init")
    .description("Initialize AMBLE — create new project or open existing one")
    .option("--non-interactive", "Skip prompts, use defaults")
    .option("--dir <path>", "Project root directory", ".")
    .action(async (options: { nonInteractive?: boolean; dir: string }) => {
      const registry = createRegistry(homedir());
      const existingProjects = registry.list();

      console.log("\n  AMBLE — Agent-Model-Based Lifecycle Engineering\n");

      if (options.nonInteractive) {
        const name = basename(resolve(options.dir)) || "amble-project";
        await createNewProject(options.dir, name, registry, false);
        return;
      }

      try {
        const { select } = await import("@inquirer/prompts");

        // Build menu choices
        const choices: Array<{ name: string; value: string }> = [
          { name: "Create a new project", value: "__new__" },
        ];

        for (const p of existingProjects) {
          choices.push({
            name: `${p.name}`,
            value: p.name,
          });
        }

        if (existingProjects.length > 0) {
          const selected = await select({
            message: "What would you like to do?",
            choices,
          });

          if (selected !== "__new__") {
            // Open existing project
            const project = registry.get(selected);
            if (!project) {
              console.error(`  Error: Project "${selected}" not found in registry.\n`);
              process.exitCode = 1;
              return;
            }

            const configPath = join(project.path, "specs", ".amble", "config.yaml");
            if (!existsSync(configPath)) {
              console.error(`  Error: Config not found at ${configPath}. Project may be corrupted.\n`);
              process.exitCode = 1;
              return;
            }

            console.log(`  ✓ Opened project: ${project.name}`);
            console.log(`    Path: ${project.path}`);
            console.log(`\n  Run 'amble spec generate --dir ${project.path}' to create specs.\n`);
            return;
          }
        }

        // Create new project
        await createNewProjectInteractive(options.dir, registry);

      } catch (error) {
        // No TTY (e.g. Claude Code Bash tool) or user hit Ctrl-C — fall back silently.
        const name = basename(resolve(options.dir)) || "amble-project";
        if ((error as Error)?.name !== "ExitPromptError") {
          console.error("  Prompts failed. Creating with defaults.");
        }
        await createNewProject(options.dir, name, registry, false);
      }
    });
}

async function createNewProjectInteractive(
  baseDir: string,
  registry: ReturnType<typeof createRegistry>,
): Promise<void> {
  const { input } = await import("@inquirer/prompts");

  // Step 1: Project name
  const projectName = await input({
    message: "Project name:",
    validate: (v) => {
      if (!/^[a-z][a-z0-9-]*$/.test(v)) return "Use lowercase letters, numbers, hyphens (e.g., my-app)";
      const existing = registry.get(v);
      if (existing) return `Project "${v}" already exists`;
      return true;
    },
  });

  // Step 2: MVI Checklist
  const problemStatement = await input({
    message: "What problem does your project solve?",
    default: "Not specified",
  });

  const primaryUsers = await input({
    message: "Who are the primary users? (comma-separated)",
    default: "Developers",
  });

  const coreCapabilities = await input({
    message: "What are the core capabilities? (comma-separated, 3-5)",
    default: "Not specified",
  });

  // Step 3: Build config and write files
  const projectDir = resolve(baseDir);
  const config = {
    budget: { maxPerSession: 5.0 },
  };

  const specsDir = join(projectDir, "specs");
  const ambleDir = join(specsDir, ".amble");
  mkdirSync(ambleDir, { recursive: true });

  writeFileSync(join(ambleDir, "config.yaml"), toYaml(config), "utf-8");

  const mviContent = [
    "# Minimum Viable Intent",
    "",
    `**Project:** ${projectName}`,
    `**Problem:** ${problemStatement}`,
    `**Users:** ${primaryUsers}`,
    `**Capabilities:** ${coreCapabilities}`,
    `**Created:** ${new Date().toISOString().split("T")[0]}`,
    "",
  ].join("\n");
  writeFileSync(join(ambleDir, "intent.md"), mviContent, "utf-8");

  // Verify Claude Code CLI is available
  const testGateway = createGateway({});
  const isUp = await testGateway.isAvailable();
  if (isUp) {
    console.log(`  ✓ Claude Code CLI found.`);
  } else {
    console.log(`  ⚠ Claude Code CLI not found. Install from: https://docs.claude.com/claude-code`);
    console.log(`    You can still use offline mode: amble spec generate --offline`);
  }

  // Register in global registry
  registry.register(projectName, projectDir);

  console.log(`  ✓ Created: specs/.amble/config.yaml`);
  console.log(`  ✓ Created: specs/.amble/intent.md`);
  console.log(`  ✓ Registered project: ${projectName}`);
  console.log(`\n  Everything is set up. Run 'amble spec generate' to create your first specification.\n`);
}

async function createNewProject(
  dir: string,
  name: string,
  registry: ReturnType<typeof createRegistry>,
  _interactive: boolean,
): Promise<void> {
  const projectDir = resolve(dir);
  const specsDir = join(projectDir, "specs");
  const ambleDir = join(specsDir, ".amble");
  const configPath = join(ambleDir, "config.yaml");

  if (existsSync(configPath)) {
    console.log("  AMBLE already initialized at", configPath);
    return;
  }

  const config = getDefaultConfig();
  mkdirSync(ambleDir, { recursive: true });
  writeFileSync(configPath, toYaml(config), "utf-8");

  // Stub intent.md so AMBLE-110's intent-wiring has a file to read.
  // Heading-only content: readProjectIntent returns null (no LLM leakage).
  // Re-run `amble init` in a TTY to fill in the MVI fields.
  const intentPath = join(ambleDir, "intent.md");
  if (!existsSync(intentPath)) {
    writeFileSync(intentPath, "# Minimum Viable Intent\n", "utf-8");
  }


  try {
    registry.register(name, projectDir);
  } catch {
    // Duplicate name — ignore in non-interactive
  }

  console.log(`  Created: ${configPath}`);
  console.log(`  Created: specs/.amble/intent.md`);
  console.log(`\n  Run 'amble spec generate' to create your first specification.\n`);
}
