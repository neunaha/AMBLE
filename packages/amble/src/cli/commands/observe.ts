/**
 * `amble observe` — health dashboard with RAG (Red/Amber/Green) status.
 * `amble observe generate` — generate observability contracts from spec constraints.
 *
 * Usage:
 *   amble observe [--project <name>] [--since <days>] [--json]
 *   amble observe generate [--project <name>] [--out <file>]
 */

import type { Command } from "commander";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { resolveProjectDir } from "../resolve-project.js";
import { createAuditLogger } from "../../core/observe/audit-logger.js";
import { computeHealthReport } from "../../core/observe/metrics.js";
import type { MetricResult, MetricStatus, HealthReport } from "../../core/observe/metrics.js";
import { createSpecGraphBuilder, readIndex, readFragment } from "../../core/index.js";
import type { ConstraintNode, SpecFragment } from "../../core/interfaces/index.js";

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const STATUS_ICON: Record<MetricStatus, string> = {
  green:  "✓",
  yellow: "⚠",
  red:    "✗",
};

const STATUS_LABEL: Record<MetricStatus, string> = {
  green:  "GREEN ",
  yellow: "YELLOW",
  red:    "RED   ",
};

function pad(s: string, width: number): string {
  return s.length >= width ? s : s + " ".repeat(width - s.length);
}

function formatMetric(m: MetricResult): string {
  const icon = STATUS_ICON[m.status];
  const label = STATUS_LABEL[m.status];
  const valueStr = `${m.value}${m.unit}`;
  return (
    `  ${icon}  ${pad(m.name, 26)} ${pad(valueStr, 12)} [${label}] ${m.message}`
  );
}

function printReport(report: HealthReport): void {
  console.log(`\nAMBLE Health Report — ${report.projectRoot}`);
  console.log(`Generated: ${report.generatedAt}`);
  console.log();

  for (const m of report.metrics) {
    console.log(formatMetric(m));
  }

  const greenCount = report.metrics.filter((m) => m.status === "green").length;
  const yellowCount = report.metrics.filter((m) => m.status === "yellow").length;
  const redCount = report.metrics.filter((m) => m.status === "red").length;

  const overallIcon = STATUS_ICON[report.overallStatus];
  const overallLabel = STATUS_LABEL[report.overallStatus].trim();

  console.log();
  console.log(
    `Overall: ${overallIcon} ${overallLabel} — ${greenCount}/6 metrics green, ${yellowCount} yellow, ${redCount} red`,
  );
  console.log();

  if (report.intentSatisfied) {
    console.log("Intent satisfied: YES — all metrics green, AMBLE spec quality guarantee met");
  } else {
    const fixTarget = report.metrics.find((m) => m.status === "red") ? "RED" : "YELLOW";
    console.log(`Intent satisfied: NO — fix ${fixTarget} metrics to satisfy AMBLE's spec quality guarantee`);
  }
  console.log();
}

// ---------------------------------------------------------------------------
// Observability contract generation
// ---------------------------------------------------------------------------

const PERF_KEYWORDS = [
  "latency", "response time", "timeout", "error rate", "uptime", "availability",
  "throughput", "memory", "cpu", "bandwidth", "performance", "retry",
];
const SECURITY_KEYWORDS = ["security", "encryption", "authentication", "authorization", "rate limit"];
const ALL_OBS_KEYWORDS = [...PERF_KEYWORDS, ...SECURITY_KEYWORDS];

interface MetricMapping {
  readonly keywords: readonly string[];
  readonly metric: string;
}

const METRIC_MAPPINGS: readonly MetricMapping[] = [
  { keywords: ["latency", "response time"], metric: "response_latency_ms" },
  { keywords: ["error rate"], metric: "error_rate_pct" },
  { keywords: ["uptime", "availability"], metric: "availability_pct" },
  { keywords: ["throughput"], metric: "throughput_rps" },
  { keywords: ["memory"], metric: "memory_usage_mb" },
  { keywords: ["encryption", "authentication"], metric: "security_compliance" },
  { keywords: ["rate limit"], metric: "rate_limit_requests_per_min" },
];

function deriveMetricName(rule: string): string {
  const lowerRule = rule.toLowerCase();
  for (const mapping of METRIC_MAPPINGS) {
    if (mapping.keywords.some((kw) => lowerRule.includes(kw))) {
      return mapping.metric;
    }
  }
  return rule.toLowerCase().split(/\W+/).filter(Boolean).slice(0, 5).join("_");
}

function hasObsKeyword(rule: string): boolean {
  const lowerRule = rule.toLowerCase();
  return ALL_OBS_KEYWORDS.some((kw) => lowerRule.includes(kw));
}

function isSecurityRule(rule: string): boolean {
  const lowerRule = rule.toLowerCase();
  return SECURITY_KEYWORDS.some((kw) => lowerRule.includes(kw));
}

interface ObsContract {
  readonly metric: string;
  readonly threshold: string;
  readonly violation_definition: string;
  readonly traces_to: string;
  readonly severity: "critical" | "warning";
  readonly spec_node_id: string;
}

function extractThreshold(rule: string): string {
  const match = rule.match(/[<>=!]+\s*\d+\s*\w*/);
  return match ? match[0].trim() : "TBD";
}

function serializeContractsAsYaml(contracts: readonly ObsContract[]): string {
  const lines: string[] = [];
  for (const c of contracts) {
    lines.push(`- metric: "${c.metric}"`);
    lines.push(`  threshold: "${c.threshold}"`);
    lines.push(`  violation_definition: "${c.violation_definition.replace(/"/g, '\\"')}"`);
    lines.push(`  traces_to: "${c.traces_to}"`);
    lines.push(`  severity: "${c.severity}"`);
    lines.push(`  spec_node_id: "${c.spec_node_id}"`);
  }
  return lines.join("\n") + (lines.length > 0 ? "\n" : "");
}

const GHERKIN_CONSTRAINT_RE = /^#\s*(Security|Performance|Reliability|Compliance)\s+constraint:\s*(.+)$/i;

function extractGherkinCommentConstraints(fragment: SpecFragment): readonly ObsContract[] {
  if (!fragment.gherkinSource) return [];
  const contracts: ObsContract[] = [];
  for (const line of fragment.gherkinSource.split("\n")) {
    const m = GHERKIN_CONSTRAINT_RE.exec(line.trim());
    if (!m) continue;
    const kind = m[1]!.toLowerCase();
    const rule = m[2]!.trim();
    contracts.push({
      metric: deriveMetricName(rule),
      threshold: extractThreshold(rule),
      violation_definition: rule,
      traces_to: fragment.feature,
      severity: (kind === "security" || kind === "compliance") ? "critical" : "warning",
      spec_node_id: `comment-${randomUUID()}`,
    });
  }
  return contracts;
}

export function generateObservabilityContracts(projectRoot: string): {
  contracts: readonly ObsContract[];
  featureCount: number;
} {
  const specsDir = join(projectRoot, "specs");
  let featureNames: readonly string[] = [];
  try {
    featureNames = readIndex(specsDir);
  } catch {
    return { contracts: [], featureCount: 0 };
  }

  const fragments: SpecFragment[] = [];
  const builder = createSpecGraphBuilder();
  for (const name of featureNames) {
    try {
      const frag = readFragment(specsDir, name);
      fragments.push(frag);
      builder.addFragment(frag);
    } catch {
      // skip unreadable fragments
    }
  }
  const graph = builder.build();

  const contracts: ObsContract[] = [];

  // Source 1: typed constraint nodes in the graph (from parseGherkin + extractConstraints)
  for (const node of graph.getNodes()) {
    if (node.type !== "constraint") continue;
    const constraint = node as ConstraintNode;
    if (!hasObsKeyword(constraint.rule)) continue;

    contracts.push({
      metric: deriveMetricName(constraint.rule),
      threshold: extractThreshold(constraint.rule),
      violation_definition: constraint.rule,
      traces_to: constraint.appliesTo.join(", "),
      severity: isSecurityRule(constraint.rule) ? "critical" : "warning",
      spec_node_id: constraint.id,
    });
  }

  // Source 2: Gherkin file-level constraint comments (# Security constraint: ...)
  for (const frag of fragments) {
    for (const c of extractGherkinCommentConstraints(frag)) {
      contracts.push(c);
    }
  }

  return { contracts, featureCount: featureNames.length };
}

// ---------------------------------------------------------------------------
// Command registration
// ---------------------------------------------------------------------------

/** Registers the `amble observe` command onto the given Commander program. */
export function registerObserveCommand(program: Command): void {
  const observe = program
    .command("observe")
    .enablePositionalOptions()
    .passThroughOptions()
    .description("Show AMBLE health dashboard with RAG status for 6 spec quality metrics")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--since <days>", "Analyse audit events from last N days", parseInt)
    .option("--json", "Output raw HealthReport as JSON")
    .action(async (options: {
      dir: string;
      project?: string;
      since?: number;
      json?: boolean;
    }) => {
      const projectRoot = resolveProjectDir(options);
      const logger = createAuditLogger(projectRoot);

      const daysAgo = options.since ?? 30;
      const events = logger.readSince(daysAgo);

      const report = computeHealthReport(projectRoot, events);

      if (options.json) {
        console.log(JSON.stringify(report, null, 2));
        return;
      }

      printReport(report);
    });

  observe
    .command("generate")
    .description("Generate observability contracts YAML from spec constraints")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .option("--out <file>", "Output file path", "observability.amble.yaml")
    .action((options: { dir: string; project?: string; out: string }) => {
      const projectRoot = resolveProjectDir(options);
      const { contracts, featureCount } = generateObservabilityContracts(projectRoot);
      const outPath = join(projectRoot, options.out);
      const yaml = serializeContractsAsYaml(contracts);
      writeFileSync(outPath, yaml, "utf-8");
      console.log(
        `Generated ${contracts.length} observability contracts from ${featureCount} features → ${options.out}`,
      );
    });
}
