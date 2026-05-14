/**
 * `amble project` subcommands: list, info, add, update-path, rename, remove
 * Full CRUD for project management.
 */

import type { Command } from "commander";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve, basename } from "node:path";
import { homedir } from "node:os";
import { createRegistry } from "../../core/registry/registry.js";
import { readIndexStats } from "../../storage/index-writer.js";
import { slugify } from "../../utils/strings.js";

export function registerProjectCommands(program: Command): void {
  const project = program
    .command("project")
    .description("Manage AMBLE projects");

  // --- amble project list ---
  project
    .command("list")
    .description("List all registered projects")
    .action(() => {
      const registry = createRegistry(homedir());
      const projects = registry.list();

      if (projects.length === 0) {
        console.log("\n  No projects registered. Run 'amble init' to create one.\n");
        return;
      }

      console.log(`\n  Projects (${projects.length}):\n`);
      for (const p of projects) {
        const configExists = existsSync(join(p.path, "specs", ".amble", "config.yaml"));
        const specsDir = join(p.path, "specs");
        let featureCount = 0;
        if (existsSync(specsDir)) {
          featureCount = readdirSync(specsDir)
            .filter((f) => !f.startsWith(".") && statSync(join(specsDir, f)).isDirectory())
            .length;
        }
        const status = configExists ? "✓" : "⚠ config missing";
        console.log(`    ${p.name}  (${featureCount} features)  ${status}`);
        console.log(`      Path: ${p.path}`);
        console.log(`      Created: ${p.created.split("T")[0]}`);
        console.log();
      }
    });

  // --- amble project info <name> ---
  project
    .command("info <name>")
    .description("Show details for a specific project")
    .action((name: string) => {
      const registry = createRegistry(homedir());
      const p = registry.get(name);

      if (!p) {
        console.error(`\n  Error: Project "${name}" not found.\n`);
        const available = registry.list().map((pr) => pr.name);
        if (available.length > 0) {
          console.log(`  Available: ${available.join(", ")}\n`);
        }
        process.exitCode = 1;
        return;
      }

      const configPath = join(p.path, "specs", ".amble", "config.yaml");
      const configExists = existsSync(configPath);
      const specsDir = join(p.path, "specs");
      let features: string[] = [];
      if (existsSync(specsDir)) {
        features = readdirSync(specsDir)
          .filter((f) => !f.startsWith(".") && statSync(join(specsDir, f)).isDirectory());
      }

      console.log(`\n  Project: ${p.name}`);
      console.log(`  Path:    ${p.path}`);
      console.log(`  Created: ${p.created}`);
      console.log(`  Config:  ${configExists ? "✓ exists" : "⚠ missing — run 'amble init'"}`);
      console.log(`  Features: ${features.length}`);
      if (features.length > 0) {
        for (const f of features) {
          console.log(`    - ${f}`);
        }
      }

      // Graph index stats
      const indexStats = readIndexStats(specsDir);
      if (indexStats.exists) {
        const nc = indexStats.nodeCount !== undefined ? String(indexStats.nodeCount) : "unknown";
        const ec = indexStats.edgeCount !== undefined ? String(indexStats.edgeCount) : "unknown";
        console.log(`  Graph index: ✓ exists  (${nc} nodes, ${ec} edges)`);
      } else {
        console.log(`  Graph index: ✗ missing — run 'amble graph rebuild'`);
      }

      const crossRefsPath = join(specsDir, ".amble", "cross-refs.json");
      console.log(`  Cross-refs:  ${existsSync(crossRefsPath) ? "✓ exists" : "✗ missing"}`);

      console.log();
    });

  // --- amble project add <path> ---
  project
    .command("add <path>")
    .description("Register an existing directory as an AMBLE project")
    .option("--name <name>", "Project name (defaults to directory basename)")
    .action((pathArg: string, options: { name?: string }) => {
      const registry = createRegistry(homedir());
      const absPath = resolve(pathArg);

      const specsDir = join(absPath, "specs");
      if (!existsSync(specsDir)) {
        console.warn(`  Warning: No 'specs/' directory found at ${absPath}. Run 'amble init' after registering.\n`);
      }

      const rawName = options.name ?? slugify(basename(absPath));
      if (!rawName) {
        console.error(`  Error: Could not derive a valid project name from "${basename(absPath)}". Use --name <name>.\n`);
        process.exitCode = 1;
        return;
      }

      try {
        registry.register(rawName, absPath);
        console.log(`\n  ✓ Registered "${rawName}" → ${absPath}\n`);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Unknown error";
        console.error(`\n  Error: ${msg}\n`);
        process.exitCode = 1;
      }
    });

  // --- amble project update-path <name> <newPath> ---
  project
    .command("update-path <name> <newPath>")
    .description("Update the filesystem path for a registered project")
    .action((name: string, newPathArg: string) => {
      const registry = createRegistry(homedir());
      const absPath = resolve(newPathArg);

      try {
        registry.updatePath(name, absPath);
        console.log(`\n  ✓ Updated path for "${name}" → ${absPath}\n`);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Unknown error";
        console.error(`\n  Error: ${msg}\n`);
        process.exitCode = 1;
      }
    });

  // --- amble project rename <old> <new> ---
  project
    .command("rename <oldName> <newName>")
    .description("Rename a project")
    .action((oldName: string, newName: string) => {
      const registry = createRegistry(homedir());

      try {
        registry.rename(oldName, newName);
        console.log(`\n  ✓ Renamed "${oldName}" → "${newName}"\n`);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Unknown error";
        console.error(`\n  Error: ${msg}\n`);
        process.exitCode = 1;
      }
    });

  // --- amble project remove <name> ---
  project
    .command("remove <name>")
    .description("Remove a project from the registry (does NOT delete files)")
    .action(async (name: string) => {
      const registry = createRegistry(homedir());
      const p = registry.get(name);

      if (!p) {
        console.error(`\n  Error: Project "${name}" not found.\n`);
        process.exitCode = 1;
        return;
      }

      // Confirm if interactive
      if (process.stdin.isTTY) {
        try {
          const { confirm } = await import("@inquirer/prompts");
          const yes = await confirm({
            message: `Remove "${name}" from registry? (files at ${p.path} will NOT be deleted)`,
            default: false,
          });
          if (!yes) {
            console.log("\n  Cancelled.\n");
            return;
          }
        } catch {
          // Non-interactive — proceed
        }
      }

      registry.remove(name);
      console.log(`\n  ✓ Removed "${name}" from registry.`);
      console.log(`  Files at ${p.path} are untouched.\n`);
    });
}
