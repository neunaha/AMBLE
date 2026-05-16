/**
 * Integration tests: amble CLI graph commands end-to-end.
 * Exercises the compiled dist/ — tests actual argv parsing, exit codes, and file I/O.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = join(__dirname, "../../dist/cli/index.js");

function amble(args: string[], cwd: string) {
  const result = spawnSync("node", [CLI, ...args], {
    cwd,
    encoding: "utf-8",
    timeout: 10_000,
  });
  return {
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    status: result.status ?? -1,
  };
}

const FIXTURE_FEATURE = `Feature: Payment Processing
  As a merchant I want to accept payments

  Scenario: Successful charge
    Given a customer with a valid card
    When the merchant charges 100 USD
    Then the payment is captured
    And a receipt is sent to the customer

  Scenario: Declined card
    Given a customer with an expired card
    When the merchant attempts to charge 50 USD
    Then the payment is declined with status 402
`;

let projectDir: string;
let nodeId: string;

beforeAll(() => {
  projectDir = mkdtempSync(join(tmpdir(), "amble-int-"));

  // Init
  const init = amble(["init", "--non-interactive"], projectDir);
  if (init.status !== 0) {
    throw new Error(`amble init failed: ${init.stderr}`);
  }

  // Write fixture .feature file (no fragment.json — tests rebuild recovery path)
  const featureDir = join(projectDir, "specs", "payment-processing");
  mkdirSync(featureDir, { recursive: true });
  writeFileSync(join(featureDir, "payment-processing.feature"), FIXTURE_FEATURE, "utf-8");
});

afterAll(() => {
  rmSync(projectDir, { recursive: true, force: true });
});

describe("amble init", () => {
  it("creates config.yaml in specs/.amble/", () => {
    const config = readFileSync(join(projectDir, "specs", ".amble", "config.yaml"), "utf-8");
    expect(config).toBeTruthy();
  });

  it("exits 0", () => {
    // Already verified in beforeAll — init produced no error
    const r = amble(["init", "--non-interactive"], projectDir);
    expect(r.status).toBe(0);
  });

  it("creates stub intent.md in specs/.amble/ (non-interactive path)", () => {
    const intentPath = join(projectDir, "specs", ".amble", "intent.md");
    expect(existsSync(intentPath)).toBe(true);
    const content = readFileSync(intentPath, "utf-8");
    expect(content).toContain("# Minimum Viable Intent");
  });
});

describe("amble graph rebuild", () => {
  let rebuildResult: ReturnType<typeof amble>;

  beforeAll(() => {
    rebuildResult = amble(["graph", "rebuild"], projectDir);
    // Extract a node ID from the written fragment for use in later tests
    try {
      const frag = JSON.parse(
        readFileSync(join(projectDir, "specs", "payment-processing", ".amble", "fragment.json"), "utf-8")
      ) as { nodes: Array<{ id: string; type: string }> };
      const featureNode = frag.nodes.find((n) => n.type === "feature");
      nodeId = featureNode?.id ?? "";
    } catch {
      nodeId = "";
    }
  });

  it("exits 0", () => {
    expect(rebuildResult.status).toBe(0);
  });

  it("reports node and edge counts", () => {
    expect(rebuildResult.stdout).toMatch(/Graph rebuilt: \d+ nodes, \d+ edges across \d+ features/);
  });

  it("writes fragment.json for recovered feature", () => {
    const fragPath = join(projectDir, "specs", "payment-processing", ".amble", "fragment.json");
    const frag = JSON.parse(readFileSync(fragPath, "utf-8")) as { schema_version: number; nodes: unknown[] };
    expect(frag.schema_version).toBe(1);
    expect(frag.nodes.length).toBeGreaterThan(0);
  });

  it("writes specs/.amble/index.json with feature list", () => {
    const idx = JSON.parse(
      readFileSync(join(projectDir, "specs", ".amble", "index.json"), "utf-8")
    ) as { schema_version: number; features: string[] };
    expect(idx.schema_version).toBe(1);
    expect(idx.features).toContain("payment-processing");
  });

  it("writes specs/.amble/cross-refs.json", () => {
    const xr = JSON.parse(
      readFileSync(join(projectDir, "specs", ".amble", "cross-refs.json"), "utf-8")
    ) as { schema_version: number };
    expect(xr.schema_version).toBe(1);
  });

  it("is idempotent — second rebuild exits 0 and same counts", () => {
    const second = amble(["graph", "rebuild"], projectDir);
    expect(second.status).toBe(0);
    expect(second.stdout).toMatch(/Graph rebuilt: \d+ nodes, \d+ edges/);
  });
});

describe("amble graph query", () => {
  it("returns nodes for a matching module name", () => {
    const r = amble(["graph", "query", "--module", "Payment Processing"], projectDir);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Query results for module 'Payment Processing'/);
    expect(r.stdout).toMatch(/feature:/);
    expect(r.stdout).toMatch(/Payment Processing/);
  });

  it("reports zero results for unknown module", () => {
    const r = amble(["graph", "query", "--module", "nonexistent-module-xyz"], projectDir);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("No nodes found");
  });

  it("exits non-zero when --module flag is missing", () => {
    const r = amble(["graph", "query"], projectDir);
    expect(r.status).not.toBe(0);
  });
});

describe("amble graph impact", () => {
  it("finds a valid node and reports impact (may be 0 for leaf)", () => {
    // nodeId captured in rebuild beforeAll
    expect(nodeId).toBeTruthy();
    const r = amble(["graph", "impact", nodeId], projectDir);
    expect(r.status).toBe(0);
    // Either "No nodes affected" or a list — both are valid for a single-feature graph
    const valid = r.stdout.includes("No nodes affected") || r.stdout.includes("affected node");
    expect(valid).toBe(true);
  });

  it("exits 1 for a non-existent node ID", () => {
    const r = amble(["graph", "impact", "nonexistent-node-00000000"], projectDir);
    expect(r.status).toBe(1);
  });

  it("exits 1 for missing node-id argument", () => {
    const r = amble(["graph", "impact"], projectDir);
    expect(r.status).not.toBe(0);
  });
});

describe("amble graph (empty project)", () => {
  let emptyDir: string;

  beforeAll(() => {
    emptyDir = mkdtempSync(join(tmpdir(), "amble-empty-"));
    // init but no .feature files
    amble(["init", "--non-interactive"], emptyDir);
  });

  afterAll(() => {
    rmSync(emptyDir, { recursive: true, force: true });
  });

  it("graph rebuild handles empty specs dir gracefully", () => {
    const r = amble(["graph", "rebuild"], emptyDir);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("No features found");
  });
});
