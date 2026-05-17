/**
 * Integration tests: amble spec generate --dry-run
 * Verifies that dry-run prints the assembled LLM prompt instead of calling
 * the gateway or crashing the Gherkin parser with a stub string.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = join(__dirname, "../../dist/cli/index.js");

function amble(args: string[], cwd: string) {
  const result = spawnSync("node", [CLI, ...args], {
    cwd,
    encoding: "utf-8",
    timeout: 15_000,
  });
  return {
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    status: result.status ?? -1,
  };
}

let projectDir: string;

beforeAll(() => {
  projectDir = mkdtempSync(join(tmpdir(), "amble-spec-int-"));
  const init = amble(["init", "--non-interactive"], projectDir);
  if (init.status !== 0) {
    throw new Error(`amble init failed: ${init.stderr}`);
  }
});

afterAll(() => {
  rmSync(projectDir, { recursive: true, force: true });
});

describe("amble spec generate --dry-run", () => {
  it("exits 0 and prints the assembled prompt (offline + dry-run)", () => {
    const result = amble(
      ["spec", "generate", "--offline", "--dry-run", "--intent", "User can log in with email and password", "--name", "user-login"],
      projectDir,
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("[dry-run]");
    expect(result.stdout).toContain("--- SYSTEM ---");
    expect(result.stdout).toContain("--- USER ---");
    // System prompt's distinctive phrase
    expect(result.stdout).toContain("AMBLE specification generator");
    // User's intent appears in the user message
    expect(result.stdout).toContain("User can log in with email and password");
  });

  it("does not output Gherkin parse errors in dry-run mode", () => {
    const result = amble(
      ["spec", "generate", "--offline", "--dry-run", "--intent", "Manage inventory levels", "--name", "inventory"],
      projectDir,
    );

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain("expected: #EOF");
    expect(result.stdout).not.toContain("[dry-run] Would spawn: claude");
    expect(result.stderr).not.toContain("Error");
  });

  it("shows resolved claude binary in dry-run header when not offline (F-001)", () => {
    const result = amble(
      ["spec", "generate", "--dry-run", "--intent", "test feature for bin visibility", "--name", "f001-bin-test"],
      projectDir,
    );

    expect(result.status).toBe(0);
    // Mode line: Binary annotation visible
    expect(result.stdout).toContain("Binary: claude");
    expect(result.stdout).toContain("[source: default]");
    // Dry-run header line: Will spawn annotation visible with source
    expect(result.stdout).toMatch(/Will spawn: claude -p --output-format json\s+\[bin source: default\]/);
  });

  it("does NOT show Binary line in offline mode (no claude spawn)", () => {
    const result = amble(
      ["spec", "generate", "--offline", "--dry-run", "--intent", "test", "--name", "f001-offline-test"],
      projectDir,
    );

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain("Binary:");
    expect(result.stdout).not.toContain("Will spawn:");
  });

  it("includes intent.md content in dry-run output when it exists (AMBLE-110 wiring)", () => {
    // Write a stub intent.md to prove the AMBLE-110 intent-wiring is active
    const ambleDir = join(projectDir, "specs", ".amble");
    mkdirSync(ambleDir, { recursive: true });
    writeFileSync(
      join(ambleDir, "intent.md"),
      [
        "# Minimum Viable Intent",
        "",
        "**Project:** e-commerce-platform",
        "**Problem:** Track customer orders in real time",
        "**Users:** Logistics operators",
        "**Capabilities:** Order tracking, notifications",
      ].join("\n"),
      "utf-8",
    );

    const result = amble(
      ["spec", "generate", "--offline", "--dry-run", "--intent", "Notification for order status", "--name", "order-notify"],
      projectDir,
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Track customer orders in real time");
  });
});
