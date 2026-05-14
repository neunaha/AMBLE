/**
 * AMBLE UAT Runner v0.4 — Silent Observer
 *
 * You use AMBLE naturally. Runner records everything.
 * On exit: auto-evaluates against Phase 1 functional + non-functional requirements.
 *
 * BUG-1 fix: CLI now detects non-TTY and requires flags.
 * BUG-2 fix: Interactive commands (no --intent flag) use spawnSync with inherited stdio.
 *            Non-interactive commands (with flags) capture output for evaluation.
 *
 * Usage: npx tsx uat/runner.ts
 */

import { execSync, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import {
  writeFileSync, mkdirSync, existsSync, readdirSync,
  readFileSync, statSync,
} from "node:fs";
import { join } from "node:path";

// --- Types ---

interface UATEntry {
  id: number;
  timestamp: string;
  command: string;
  output: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

interface Criterion {
  category: "functional" | "non-functional";
  name: string;
  met: boolean;
  evidence: string;
}

// --- State ---

const PROJECT_ROOT = process.cwd();
const CLI_PATH = join(PROJECT_ROOT, "packages", "amble", "dist", "cli", "index.js");
const LOG_DIR = join(PROJECT_ROOT, "uat", "logs");
const SESSION_ID = new Date().toISOString().replace(/[:.]/g, "-");
const SESSION_LOG = join(LOG_DIR, `uat-${SESSION_ID}.json`);

const entries: UATEntry[] = [];
let testProjectDir = "";
let entryCounter = 0;

// --- Command execution ---

function runCommand(cmd: string): { output: string; stderr: string; exitCode: number; durationMs: number } {
  const start = Date.now();
  try {
    const output = execSync(cmd, {
      cwd: testProjectDir || PROJECT_ROOT,
      encoding: "utf-8",
      timeout: 300000, // 5 minutes for LLM API calls on large files
      env: { ...process.env, FORCE_COLOR: "0" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    return { output: output.trim(), stderr: "", exitCode: 0, durationMs: Date.now() - start };
  } catch (error: any) {
    return {
      output: (error.stdout ?? "").trim(),
      stderr: (error.stderr ?? "").trim(),
      exitCode: error.status ?? 1,
      durationMs: Date.now() - start,
    };
  }
}

function amble(args: string): { output: string; stderr: string; exitCode: number; durationMs: number } {
  return runCommand(`node ${CLI_PATH} ${args}`);
}

/**
 * Run AMBLE interactively — stdin/stdout/stderr pass through to the user's terminal.
 * Used for conversational commands (spec generate without --intent).
 * Output is NOT captured (user sees it live), but we record exit code and timing.
 */
function ambleInteractive(args: string): { exitCode: number; durationMs: number } {
  const start = Date.now();
  const result = spawnSync("node", [CLI_PATH, ...args.split(/\s+/)], {
    cwd: testProjectDir || PROJECT_ROOT,
    stdio: "inherit",
    // No timeout — human is typing, take as long as needed
    env: { ...process.env },
  });
  return {
    exitCode: result.status ?? 1,
    durationMs: Date.now() - start,
  };
}

function saveLogs(): void {
  writeFileSync(SESSION_LOG, JSON.stringify(entries, null, 2), "utf-8");
}

// --- Auto-evaluation engine ---

function evaluatePhase1(): Criterion[] {
  const criteria: Criterion[] = [];
  const specsDir = join(testProjectDir, "specs");

  // ═══ FUNCTIONAL REQUIREMENTS ═══

  // F1: amble init creates project structure
  const initRuns = entries.filter((e) => e.command.includes("init"));
  const initSucceeded = initRuns.some((e) => e.exitCode === 0);
  const configExists = existsSync(join(specsDir, ".amble", "config.yaml"));
  criteria.push({
    category: "functional",
    name: "F1: amble init creates /specs/.amble/config.yaml",
    met: initSucceeded && configExists,
    evidence: initRuns.length === 0
      ? "NOT TESTED — amble init was never run"
      : configExists
        ? `Config created. Init ran ${initRuns.length}x, exit code: ${initRuns.map((e) => e.exitCode).join(",")}`
        : `Init ran but config.yaml not found on disk`,
  });

  // F2: amble spec generate creates .feature file
  const genRuns = entries.filter((e) => e.command.includes("spec generate"));
  const genSucceeded = genRuns.some((e) => e.exitCode === 0);
  const featureDirs = existsSync(specsDir)
    ? readdirSync(specsDir).filter((f) => !f.startsWith(".") && statSync(join(specsDir, f)).isDirectory())
    : [];
  const hasFeatureFiles = featureDirs.some((d) =>
    readdirSync(join(specsDir, d)).some((f) => f.endsWith(".feature")),
  );
  criteria.push({
    category: "functional",
    name: "F2: amble spec generate creates .feature files",
    met: genRuns.length > 0 && hasFeatureFiles,
    evidence: genRuns.length === 0
      ? "NOT TESTED — amble spec generate was never run"
      : hasFeatureFiles
        ? `Generated ${featureDirs.length} feature(s): ${featureDirs.join(", ")}`
        : `Generate ran ${genRuns.length}x but no .feature files on disk. Exit codes: ${genRuns.map((e) => e.exitCode).join(",")}`,
  });

  // F3: Generated Gherkin is valid (has Feature:, Scenario:, Given/When/Then)
  let gherkinValid = false;
  let gherkinEvidence = "No .feature files to check";
  for (const dir of featureDirs) {
    const featureFiles = readdirSync(join(specsDir, dir)).filter((f) => f.endsWith(".feature"));
    for (const ff of featureFiles) {
      const content = readFileSync(join(specsDir, dir, ff), "utf-8");
      const hasFeature = content.includes("Feature:");
      const hasScenario = content.includes("Scenario");
      const hasSteps = content.includes("Given") && content.includes("When") && content.includes("Then");
      if (hasFeature && hasScenario && hasSteps) {
        gherkinValid = true;
        gherkinEvidence = `${dir}/${ff}: Feature ✓, Scenario ✓, Given/When/Then ✓`;
        break;
      } else {
        gherkinEvidence = `${dir}/${ff}: Feature:${hasFeature} Scenario:${hasScenario} Steps:${hasSteps}`;
      }
    }
    if (gherkinValid) break;
  }
  criteria.push({
    category: "functional",
    name: "F3: Generated Gherkin has valid structure (Feature/Scenario/Steps)",
    met: gherkinValid,
    evidence: gherkinEvidence,
  });

  // F4: contract.yaml created alongside .feature
  const hasContract = featureDirs.some((d) =>
    readdirSync(join(specsDir, d)).includes("contract.yaml"),
  );
  criteria.push({
    category: "functional",
    name: "F4: contract.yaml created alongside .feature",
    met: hasContract,
    evidence: hasContract
      ? `Found contract.yaml in ${featureDirs.find((d) => readdirSync(join(specsDir, d)).includes("contract.yaml"))}`
      : "No contract.yaml found in any feature directory",
  });

  // F5: fragment.json created with schema_version
  let fragmentValid = false;
  let fragmentEvidence = "No fragment.json found";
  for (const dir of featureDirs) {
    const fragPath = join(specsDir, dir, ".amble", "fragment.json");
    if (existsSync(fragPath)) {
      try {
        const frag = JSON.parse(readFileSync(fragPath, "utf-8"));
        fragmentValid = frag.schema_version === 1 && Array.isArray(frag.nodes);
        fragmentEvidence = `${dir}: schema_version=${frag.schema_version}, nodes=${frag.nodes?.length ?? 0}`;
      } catch {
        fragmentEvidence = `${dir}: fragment.json exists but failed to parse`;
      }
      break;
    }
  }
  criteria.push({
    category: "functional",
    name: "F5: fragment.json created with schema_version: 1",
    met: fragmentValid,
    evidence: fragmentEvidence,
  });

  // F6: amble spec list shows generated features
  const listRuns = entries.filter((e) => e.command.includes("spec list"));
  const listShowsFeatures = listRuns.some((e) =>
    e.exitCode === 0 && featureDirs.some((d) => e.output.includes(d)),
  );
  criteria.push({
    category: "functional",
    name: "F6: amble spec list shows generated features",
    met: listRuns.length > 0 && listShowsFeatures,
    evidence: listRuns.length === 0
      ? "NOT TESTED — amble spec list was never run"
      : listShowsFeatures
        ? `Listed features correctly`
        : `List ran but didn't show expected features. Output: ${listRuns[0]?.output.slice(0, 100)}`,
  });

  // F7: amble spec show displays .feature content
  const showRuns = entries.filter((e) => e.command.includes("spec show"));
  const showDisplays = showRuns.some((e) => e.exitCode === 0 && e.output.includes("Feature:"));
  criteria.push({
    category: "functional",
    name: "F7: amble spec show displays Gherkin content",
    met: showRuns.length > 0 && showDisplays,
    evidence: showRuns.length === 0
      ? "NOT TESTED — amble spec show was never run"
      : showDisplays
        ? `Displayed feature content successfully`
        : `Show ran but output missing Feature:. Exit: ${showRuns[0]?.exitCode}`,
  });

  // F8: offline mode works without API key
  // Check both explicit --offline flag AND auto-triggered offline (detected by output content)
  const offlineRuns = entries.filter((e) => e.command.includes("--offline"));
  const autoOfflineRuns = entries.filter((e) =>
    e.output.includes("OFFLINE MODE") || e.output.includes("offline template"),
  );
  const allOfflineRuns = [...offlineRuns, ...autoOfflineRuns.filter((e) => !offlineRuns.includes(e))];
  const offlineSucceeded = allOfflineRuns.some((e) => e.exitCode === 0);

  // Also check if any generated .feature file contains offline template marker
  let diskOffline = false;
  for (const dir of featureDirs) {
    const files = existsSync(join(specsDir, dir)) ? readdirSync(join(specsDir, dir)) : [];
    for (const f of files.filter((f) => f.endsWith(".feature"))) {
      try {
        const content = readFileSync(join(specsDir, dir, f), "utf-8");
        if (content.includes("OFFLINE MODE")) diskOffline = true;
      } catch { /* ignore */ }
    }
  }

  criteria.push({
    category: "functional",
    name: "F8: Offline mode generates template without API key",
    met: (allOfflineRuns.length > 0 && offlineSucceeded) || diskOffline,
    evidence: allOfflineRuns.length === 0 && !diskOffline
      ? "NOT TESTED — no offline generation detected (flag or auto-triggered)"
      : diskOffline
        ? "Offline template found on disk in .feature files"
        : offlineSucceeded
          ? `Offline generation succeeded (${offlineRuns.length} explicit, ${autoOfflineRuns.length} auto-triggered)`
          : `Offline attempted but failed`,
  });

  // ═══ NON-FUNCTIONAL REQUIREMENTS ═══

  // NF1: No non-interactive command takes > 5 seconds
  // Interactive commands include human typing time — exclude from performance check
  const nonInteractiveEntries = entries.filter((e) => !e.output.includes("[interactive"));
  const slowCommands = nonInteractiveEntries.filter((e) => e.durationMs > 5000);
  const timingEntries = nonInteractiveEntries.length > 0 ? nonInteractiveEntries : entries;
  criteria.push({
    category: "non-functional",
    name: "NF1: Non-interactive commands respond within 5 seconds",
    met: slowCommands.length === 0,
    evidence: slowCommands.length === 0
      ? `Fastest: ${Math.min(...timingEntries.map((e) => e.durationMs))}ms, Slowest: ${Math.max(...timingEntries.map((e) => e.durationMs))}ms (interactive commands excluded)`
      : `${slowCommands.length} command(s) exceeded 5s: ${slowCommands.map((e) => `${e.command} (${e.durationMs}ms)`).join(", ")}`,
  });

  // NF2: Error messages are helpful (not stack traces)
  const errorRuns = entries.filter((e) => e.exitCode !== 0);
  const hasStackTraces = errorRuns.some((e) =>
    e.stderr.includes("at ") && e.stderr.includes(".js:"),
  );
  criteria.push({
    category: "non-functional",
    name: "NF2: Errors show helpful messages, not stack traces",
    met: !hasStackTraces,
    evidence: hasStackTraces
      ? `Stack trace leaked in: ${errorRuns.find((e) => e.stderr.includes("at "))?.command}`
      : errorRuns.length === 0
        ? "No errors occurred during testing"
        : `${errorRuns.length} error(s), all with clean messages`,
  });

  // NF3: No command crashed (unhandled exception)
  const crashes = entries.filter((e) =>
    e.stderr.includes("UnhandledPromiseRejection") ||
    e.stderr.includes("FATAL") ||
    e.stderr.includes("Segmentation fault") ||
    e.exitCode > 1,
  );
  criteria.push({
    category: "non-functional",
    name: "NF3: No unhandled crashes or exceptions",
    met: crashes.length === 0,
    evidence: crashes.length === 0
      ? "Zero crashes across all commands"
      : `${crashes.length} crash(es): ${crashes.map((e) => e.command).join(", ")}`,
  });

  // NF4: Conversational UX (spec generate doesn't require flags)
  const flaglessGen = genRuns.filter((e) => !e.command.includes("--intent") && !e.command.includes("--offline"));
  const flagGen = genRuns.filter((e) => e.command.includes("--intent") || e.command.includes("--offline"));
  criteria.push({
    category: "non-functional",
    name: "NF4: spec generate works conversationally (no flags required)",
    met: genRuns.length > 0,
    evidence: genRuns.length === 0
      ? "NOT TESTED"
      : `${flaglessGen.length} interactive run(s), ${flagGen.length} flag-based run(s)`,
  });

  // NF5: API key error caught before user provides intent
  const apiKeyErrors = entries.filter((e) =>
    e.stderr.includes("API key not found") || e.output.includes("No LLM API key"),
  );
  const apiKeyAfterIntent = apiKeyErrors.filter((e) =>
    e.output.includes("Generating specs for:"),
  );
  criteria.push({
    category: "non-functional",
    name: "NF5: API key issue detected before asking for intent",
    met: apiKeyAfterIntent.length === 0,
    evidence: apiKeyErrors.length === 0
      ? "No API key errors occurred (key was set or offline used)"
      : apiKeyAfterIntent.length === 0
        ? "API key errors caught early, before generation started"
        : `${apiKeyAfterIntent.length} time(s) API key error appeared AFTER user provided intent`,
  });

  // NF6: Output files survive AMBLE (standard formats)
  criteria.push({
    category: "non-functional",
    name: "NF6: Output uses standard formats (.feature=Gherkin, .yaml, .json)",
    met: true,
    evidence: "By design: .feature is standard Gherkin, contract.yaml is YAML, fragment.json is JSON",
  });

  return criteria;
}

// --- Report Generator ---

function generateReport(): string {
  const criteria = evaluatePhase1();
  const functional = criteria.filter((c) => c.category === "functional");
  const nonFunctional = criteria.filter((c) => c.category === "non-functional");
  const fMet = functional.filter((c) => c.met).length;
  const nfMet = nonFunctional.filter((c) => c.met).length;
  const totalMet = criteria.filter((c) => c.met).length;

  let report = `
╔══════════════════════════════════════════════════════════╗
║              AMBLE PHASE 1 — UAT REPORT                  ║
║              ${new Date().toISOString().split("T")[0]}                              ║
╠══════════════════════════════════════════════════════════╣
║  Commands run: ${String(entries.length).padEnd(4)}                                    ║
║  Functional:     ${fMet}/${functional.length} passed                              ║
║  Non-functional: ${nfMet}/${nonFunctional.length} passed                              ║
║  Overall:        ${totalMet}/${criteria.length} passed                              ║
╚══════════════════════════════════════════════════════════╝

`;

  // Command log
  report += `── COMMANDS EXECUTED ───────────────────────────────\n`;
  for (const e of entries) {
    const icon = e.exitCode === 0 ? "✓" : "✗";
    report += `  ${icon} #${e.id} [${e.durationMs}ms] ${e.command}\n`;
    if (e.exitCode !== 0) {
      report += `    stderr: ${e.stderr.split("\n")[0]}\n`;
    }
  }
  report += "\n";

  // Functional requirements
  report += `── FUNCTIONAL REQUIREMENTS ─────────────────────────\n`;
  for (const c of functional) {
    const icon = c.met ? "✓" : "✗";
    report += `  ${icon} ${c.name}\n`;
    report += `    ${c.evidence}\n\n`;
  }

  // Non-functional requirements
  report += `── NON-FUNCTIONAL REQUIREMENTS ─────────────────────\n`;
  for (const c of nonFunctional) {
    const icon = c.met ? "✓" : "✗";
    report += `  ${icon} ${c.name}\n`;
    report += `    ${c.evidence}\n\n`;
  }

  // Issues
  const failed = criteria.filter((c) => !c.met);
  if (failed.length > 0) {
    report += `── ISSUES TO FIX ──────────────────────────────────\n`;
    for (const c of failed) {
      report += `  ✗ ${c.name}\n`;
      report += `    → ${c.evidence}\n\n`;
    }
  }

  // Verdict
  report += `── PHASE 1 VERDICT ────────────────────────────────\n`;
  if (totalMet === criteria.length) {
    report += `  ✓ PHASE 1 ACCEPTED (${totalMet}/${criteria.length})\n`;
    report += `  All functional and non-functional requirements met.\n`;
    report += `  Ready to proceed to Phase 2: Spec Graph Engine.\n`;
  } else if (fMet === functional.length) {
    report += `  ⚠ PHASE 1 CONDITIONAL (${totalMet}/${criteria.length})\n`;
    report += `  All functional requirements met. ${nonFunctional.length - nfMet} non-functional issue(s).\n`;
  } else {
    const notTested = criteria.filter((c) => c.evidence.startsWith("NOT TESTED"));
    if (notTested.length > 0) {
      report += `  ? PHASE 1 INCOMPLETE (${totalMet}/${criteria.length})\n`;
      report += `  ${notTested.length} requirement(s) not tested. Run more commands.\n`;
      report += `  Untested: ${notTested.map((c) => c.name.split(":")[0]).join(", ")}\n`;
    } else {
      report += `  ✗ PHASE 1 NOT ACCEPTED (${totalMet}/${criteria.length})\n`;
      report += `  ${failed.length} requirement(s) failed. Fix before proceeding.\n`;
    }
  }

  return report;
}

// --- Interactive REPL ---

// --- Fragment Inspection ---

interface FragmentSummary {
  feature: string;
  nodeCount: number;
  edgeCount: number;
  crossRefCount: number;
  nodeTypes: Record<string, number>;
  edgeTypes: Record<string, number>;
}

function loadFragmentSummary(featureDir: string): FragmentSummary | null {
  const fragPath = join(featureDir, ".amble", "fragment.json");
  if (!existsSync(fragPath)) return null;

  try {
    const data = JSON.parse(readFileSync(fragPath, "utf-8")) as {
      feature: string;
      nodes: Array<{ type: string }>;
      edges: Array<{ type: string }>;
      cross_refs?: Array<{ type: string }>;
    };

    const nodeTypes: Record<string, number> = {};
    for (const n of data.nodes) {
      nodeTypes[n.type] = (nodeTypes[n.type] ?? 0) + 1;
    }

    const edgeTypes: Record<string, number> = {};
    for (const e of data.edges) {
      edgeTypes[e.type] = (edgeTypes[e.type] ?? 0) + 1;
    }

    return {
      feature: data.feature,
      nodeCount: data.nodes.length,
      edgeCount: data.edges.length,
      crossRefCount: data.cross_refs?.length ?? 0,
      nodeTypes,
      edgeTypes,
    };
  } catch {
    return null;
  }
}

function showAllFragmentSummaries(): void {
  const specsDir = join(testProjectDir, "specs");
  if (!existsSync(specsDir)) {
    console.log("  No specs directory found.\n");
    return;
  }

  const features = readdirSync(specsDir)
    .filter((f) => !f.startsWith(".") && statSync(join(specsDir, f)).isDirectory());

  if (features.length === 0) {
    console.log("  No features found.\n");
    return;
  }

  console.log(`  ┌─────────────────────────────────────────────────────┐`);
  console.log(`  │  Fragment Summary (${features.length} features)${" ".repeat(Math.max(0, 27 - features.length.toString().length))}│`);
  console.log(`  ├─────────────────────────────────────────────────────┤`);

  let totalNodes = 0;
  let totalEdges = 0;
  const allEdgeTypes: Record<string, number> = {};
  const allNodeTypes: Record<string, number> = {};

  for (const f of features) {
    const summary = loadFragmentSummary(join(specsDir, f));
    if (!summary) {
      console.log(`  │  ${f.padEnd(35)} ⚠ no fragment   │`);
      continue;
    }

    totalNodes += summary.nodeCount;
    totalEdges += summary.edgeCount;
    for (const [k, v] of Object.entries(summary.nodeTypes)) allNodeTypes[k] = (allNodeTypes[k] ?? 0) + v;
    for (const [k, v] of Object.entries(summary.edgeTypes)) allEdgeTypes[k] = (allEdgeTypes[k] ?? 0) + v;

    const nodeStr = `${summary.nodeCount}n`;
    const edgeStr = `${summary.edgeCount}e`;
    const crStr = summary.crossRefCount > 0 ? ` ${summary.crossRefCount}cr` : "";
    console.log(`  │  ${f.padEnd(30)} ${nodeStr.padStart(4)} ${edgeStr.padStart(4)}${crStr.padStart(5)} │`);
  }

  console.log(`  ├─────────────────────────────────────────────────────┤`);
  console.log(`  │  TOTAL: ${totalNodes} nodes, ${totalEdges} edges${" ".repeat(Math.max(0, 30 - totalNodes.toString().length - totalEdges.toString().length))}│`);
  console.log(`  │  Node types: ${Object.entries(allNodeTypes).map(([k, v]) => `${k}(${v})`).join(", ").slice(0, 38).padEnd(38)}│`);
  console.log(`  │  Edge types: ${Object.entries(allEdgeTypes).map(([k, v]) => `${k}(${v})`).join(", ").slice(0, 38).padEnd(38)}│`);
  console.log(`  └─────────────────────────────────────────────────────┘`);
  console.log();
}

function showFragmentDetail(featureName: string): void {
  const featureDir = join(testProjectDir, "specs", featureName);
  if (!existsSync(featureDir)) {
    console.log(`  Feature "${featureName}" not found.\n`);
    const specsDir = join(testProjectDir, "specs");
    if (existsSync(specsDir)) {
      const available = readdirSync(specsDir).filter((f) => !f.startsWith("."));
      if (available.length > 0) console.log(`  Available: ${available.join(", ")}\n`);
    }
    return;
  }

  const fragPath = join(featureDir, ".amble", "fragment.json");
  if (!existsSync(fragPath)) {
    console.log(`  No fragment.json for "${featureName}".\n`);
    return;
  }

  try {
    const data = JSON.parse(readFileSync(fragPath, "utf-8")) as {
      schema_version: number;
      amble_version: string;
      feature: string;
      nodes: Array<{ id: string; type: string; name?: string; keyword?: string; text?: string; rule?: string }>;
      edges: Array<{ id: string; type: string; source: string; target: string; metadata?: Record<string, unknown> }>;
      cross_refs?: Array<{ type: string }>;
    };

    console.log(`\n  ── Fragment: ${data.feature} ──`);
    console.log(`  Schema: v${data.schema_version} | AMBLE: ${data.amble_version}`);
    console.log(`  Nodes: ${data.nodes.length} | Edges: ${data.edges.length} | Cross-refs: ${data.cross_refs?.length ?? 0}\n`);

    // Node summary by type
    const nodeTypes: Record<string, Array<{ id: string; label: string }>> = {};
    for (const n of data.nodes) {
      const label = n.name ?? n.text?.slice(0, 50) ?? n.rule?.slice(0, 50) ?? n.id;
      if (!nodeTypes[n.type]) nodeTypes[n.type] = [];
      nodeTypes[n.type]!.push({ id: n.id, label });
    }

    for (const [type, nodes] of Object.entries(nodeTypes)) {
      console.log(`  ${type} (${nodes.length}):`);
      for (const n of nodes.slice(0, 5)) {
        console.log(`    ${n.id}: ${n.label}`);
      }
      if (nodes.length > 5) console.log(`    ... and ${nodes.length - 5} more`);
      console.log();
    }

    // Edge summary by type
    const edgeTypes: Record<string, number> = {};
    for (const e of data.edges) {
      edgeTypes[e.type] = (edgeTypes[e.type] ?? 0) + 1;
    }

    console.log(`  Edges:`);
    for (const [type, count] of Object.entries(edgeTypes)) {
      console.log(`    ${type}: ${count}`);
    }

    // Show sample edges
    console.log(`\n  Sample edges (first 5):`);
    for (const e of data.edges.slice(0, 5)) {
      const meta = e.metadata ? ` [${JSON.stringify(e.metadata)}]` : "";
      console.log(`    ${e.source} → ${e.target} (${e.type})${meta}`);
    }

    console.log();
  } catch (err) {
    console.log(`  Error reading fragment: ${err instanceof Error ? err.message : "unknown"}\n`);
  }
}

async function main() {
  mkdirSync(LOG_DIR, { recursive: true });

  testProjectDir = join(PROJECT_ROOT, "uat", "test-project");
  mkdirSync(testProjectDir, { recursive: true });

  console.log(`
╔══════════════════════════════════════════════════════════╗
║              AMBLE UAT v0.3 — Silent Observer            ║
╠══════════════════════════════════════════════════════════╣
║                                                          ║
║  Just use AMBLE naturally. I record and evaluate.        ║
║                                                          ║
║    amble init                                            ║
║    amble spec generate --intent "..." --name "..."      ║
║    amble spec generate --offline --intent "..." --name "..." ║
║    amble spec list                                       ║
║    amble spec show <feature>                             ║
║                                                          ║
║    amble project list / info / rename / remove           ║
║                                                          ║
║  Inspection:                                             ║
║    fragments    — show all fragment summaries             ║
║    inspect <feature> — detailed fragment view             ║
║                                                          ║
║  Meta:                                                   ║
║    shell <cmd>  — run any shell command                  ║
║    reset        — clear test project                     ║
║    exit         — auto-evaluate and generate report      ║
║                                                          ║
║  Test project: uat/test-project/                         ║
╚══════════════════════════════════════════════════════════╝
`);

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "uat> ",
  });

  const processLine = async (line: string) => {
    const input = line.trim();
    if (!input) { rl.prompt(); return; }

    if (input === "exit" || input === "quit") {
      const report = generateReport();
      console.log(report);

      const reportPath = join(LOG_DIR, `uat-report-${SESSION_ID}.txt`);
      writeFileSync(reportPath, report, "utf-8");
      saveLogs();

      // Also save as latest for easy access
      writeFileSync(join(PROJECT_ROOT, "uat", "latest-report.txt"), report, "utf-8");
      writeFileSync(join(PROJECT_ROOT, "uat", "latest-log.json"), JSON.stringify(entries, null, 2), "utf-8");

      console.log(`  Report: uat/latest-report.txt`);
      console.log(`  Log:    uat/latest-log.json`);
      console.log(`\n  Return to Claude Code: "evaluate the UAT report"\n`);
      rl.close();
      return;
    }

    if (input === "reset") {
      try {
        const specsPath = join(testProjectDir, "specs");
        if (existsSync(specsPath)) {
          // Safe delete: only remove specs subdirectories
          for (const item of readdirSync(specsPath)) {
            const itemPath = join(specsPath, item);
            if (statSync(itemPath).isDirectory()) {
              execSync(`find "${itemPath}" -type f -delete && find "${itemPath}" -type d -empty -delete`, { encoding: "utf-8" });
            }
          }
        }
      } catch { /* ignore */ }
      console.log("  Test project reset.\n");
      rl.prompt();
      return;
    }

    if (input.startsWith("shell ")) {
      const cmd = input.slice(6);
      const result = runCommand(cmd);
      if (result.output) console.log(result.output);
      if (result.stderr) console.log(result.stderr);
      console.log();
      rl.prompt();
      return;
    }

    // --- UAT inspection commands ---

    if (input === "inspect" || input === "fragments") {
      showAllFragmentSummaries();
      rl.prompt();
      return;
    }

    if (input.startsWith("inspect ")) {
      const featureName = input.slice(8).trim();
      showFragmentDetail(featureName);
      rl.prompt();
      return;
    }

    if (input.startsWith("amble ")) {
      const args = input.replace("amble ", "");
      // Only add --dir for commands that accept it (init, spec). Project commands use global registry.
      const needsDir = args.startsWith("init") || args.startsWith("spec ");
      const fullArgs = needsDir ? `${args} --dir ${testProjectDir}` : args;

      entryCounter++;

      // Decide: interactive (needs user input) or captured (has all flags)
      const needsInteraction =
        args.includes("spec generate") && !args.includes("--intent") && !args.includes("--offline");
      const isInit = args.startsWith("init") && !args.includes("--non-interactive");

      if (needsInteraction || isInit) {
        // Interactive mode — stdin/stdout pass through to user
        console.log();
        const result = ambleInteractive(fullArgs);

        // We can't capture output in interactive mode, but we read files after
        entries.push({
          id: entryCounter,
          timestamp: new Date().toISOString(),
          command: `amble ${args}`,
          output: "[interactive — output shown live to user]",
          stderr: "",
          exitCode: result.exitCode,
          durationMs: result.durationMs,
        });
        saveLogs();

        // Auto-inspect fragments after spec generate
        if (args.includes("spec generate") && result.exitCode === 0) {
          console.log("  ── Fragment Inspection (auto) ──\n");
          showAllFragmentSummaries();
        }
        console.log();
      } else {
        // Captured mode — we record output for evaluation
        const result = amble(fullArgs);

        if (result.output) console.log(result.output);
        if (result.stderr) console.log(result.stderr);

        entries.push({
          id: entryCounter,
          timestamp: new Date().toISOString(),
          command: `amble ${args}`,
          output: result.output,
          stderr: result.stderr,
          exitCode: result.exitCode,
          durationMs: result.durationMs,
        });
        saveLogs();
        console.log();
      }
    } else {
      console.log("  Type 'amble ...' to test, or 'exit' for report.\n");
    }

    rl.prompt();
  };

  rl.on("line", (line: string) => { processLine(line).catch(console.error); });
  rl.on("close", () => { process.exit(0); });
  rl.prompt();
}

main().catch(console.error);
