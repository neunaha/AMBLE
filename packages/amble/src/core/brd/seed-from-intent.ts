import type { FreeformSections } from "./schema.js";

export interface ParsedMVI {
  project: string | null;
  problem: string | null;
  users: string | null;
  capabilities: string | null;
}

export function parseIntentMVI(content: string): ParsedMVI {
  const lines = content.split("\n");
  let start = 0;
  if (lines[0]?.trim() === "# Minimum Viable Intent") {
    start = 1;
    while (start < lines.length && lines[start]?.trim() === "") start++;
  }
  const bodyLines = lines.slice(start);

  function extractField(label: string): string | null {
    const regex = new RegExp(`^\\*\\*${label}:\\*\\*\\s*(.+)$`, "i");
    for (const line of bodyLines) {
      const m = line.trim().match(regex);
      if (m && m[1]?.trim()) return m[1].trim();
    }
    return null;
  }

  return {
    project: extractField("Project"),
    problem: extractField("Problem"),
    users: extractField("Users"),
    capabilities: extractField("Capabilities"),
  };
}

export function mapIntentToFreeform(
  parsed: ParsedMVI,
): { freeform: Partial<FreeformSections>; title: string | null } {
  const freeform: Partial<FreeformSections> = {};
  const title = parsed.project;

  if (parsed.project) {
    freeform.executive_summary_what = `${parsed.project} is being built to address a specific need.`;
  }

  if (parsed.problem) {
    freeform.problem_statement = parsed.problem;
  }

  if (parsed.users) {
    const personas = parsed.users
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    freeform.primary_users = personas.map((persona) => ({
      persona,
      description: "Primary user group",
      primary_need: parsed.problem ?? "TBD",
    }));
  }

  if (parsed.capabilities) {
    freeform.scope_in = parsed.capabilities
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
  }

  return { freeform, title };
}
