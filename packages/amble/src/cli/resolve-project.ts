import { resolve, join } from "node:path";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { createRegistry } from "../core/registry/registry.js";

export function resolveProjectDir(options: { dir: string; project?: string }): string {
  const registry = createRegistry(homedir());

  if (options.project) {
    const p = registry.get(options.project);
    if (!p) {
      const available = registry.list().map((pr) => pr.name);
      const hint = available.length > 0 ? `  Available: ${available.join(", ")}\n` : "";
      console.error(`\n  Error: Project "${options.project}" not found.\n${hint}`);
      process.exit(1);
    }
    return p.path;
  }

  const absDir = resolve(options.dir);
  const projects = registry.list();
  const isRegistered = projects.some((p) => resolve(p.path) === absDir);
  const hasLocalConfig = existsSync(join(absDir, "specs", ".amble", "config.yaml"));
  if (!isRegistered && !hasLocalConfig) {
    console.warn(
      `  Warning: ${absDir} is not a registered AMBLE project.\n  Run 'amble init' to register it, or use --project <name>.\n`,
    );
  }
  return absDir;
}
