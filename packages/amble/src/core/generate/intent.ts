/**
 * Reads specs/.amble/intent.md and returns its meaningful content for prompt injection.
 * Returns null if the file is absent or unreadable — callers treat null as "no context."
 */

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const MAX_INTENT_CHARS = 2000;

export function readProjectIntent(specsDir: string): string | null {
  const intentPath = join(specsDir, ".amble", "intent.md");

  if (!existsSync(intentPath)) {
    return null;
  }

  let raw: string;
  try {
    raw = readFileSync(intentPath, "utf-8");
  } catch {
    return null;
  }

  // Strip the leading "# Minimum Viable Intent" heading and any immediately following blank lines
  const lines = raw.split("\n");
  let start = 0;
  if (lines[0]?.trim() === "# Minimum Viable Intent") {
    start = 1;
    while (start < lines.length && lines[start]?.trim() === "") {
      start++;
    }
  }

  const content = lines.slice(start).join("\n").trim();
  if (content.length === 0) {
    return null;
  }

  if (content.length <= MAX_INTENT_CHARS) {
    return content;
  }

  return content.slice(0, MAX_INTENT_CHARS) + "…";
}
