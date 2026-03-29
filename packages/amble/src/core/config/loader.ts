/**
 * Config loader — reads and validates .amble/config.yaml
 */

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { AmbleConfigSchema, type AmbleConfig } from "./schema.js";

export function loadConfig(projectRoot: string): AmbleConfig {
  const configPath = join(projectRoot, "specs", ".amble", "config.yaml");

  if (!existsSync(configPath)) {
    throw new Error(
      `AMBLE config not found at ${configPath}. Run 'amble init' first.`,
    );
  }

  const raw = readFileSync(configPath, "utf-8");
  const parsed = parseYaml(raw) as unknown;
  const result = AmbleConfigSchema.safeParse(parsed);

  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid AMBLE config at ${configPath}:\n${issues}`);
  }

  return result.data;
}

export function getDefaultConfig(): AmbleConfig {
  return {
    provider: "anthropic",
    model: "claude-sonnet-4-20250514",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    budget: {
      maxPerSession: 5.0,
      warningThreshold: 0.8,
    },
  };
}
