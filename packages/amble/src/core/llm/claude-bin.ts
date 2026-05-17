/**
 * Resolves which `claude` binary the LLM gateway invokes for `claude -p`.
 *
 * Priority:
 *   1. <specsDir>/.amble/claude-bin  (per-project override, gitignored)
 *   2. AMBLE_CLAUDE_BIN              (environment variable)
 *   3. "claude"                      (default)
 *
 * Managed by the /amble-bin slash command.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface ResolvedClaudeBin {
  readonly bin: string;
  readonly source: "file" | "env" | "default";
}

const DEFAULT_BIN = "claude";
const ENV_VAR = "AMBLE_CLAUDE_BIN";

export function resolveClaudeBin(specsDir?: string): ResolvedClaudeBin {
  if (specsDir) {
    const path = join(specsDir, ".amble", "claude-bin");
    if (existsSync(path)) {
      try {
        const content = readFileSync(path, "utf-8").trim();
        if (content.length > 0) {
          return { bin: content, source: "file" };
        }
      } catch {
        // unreadable file — fall through
      }
    }
  }

  const env = process.env[ENV_VAR]?.trim();
  if (env && env.length > 0) {
    return { bin: env, source: "env" };
  }

  return { bin: DEFAULT_BIN, source: "default" };
}
