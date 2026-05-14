/**
 * Health metrics — compute 6 RAG-status SLO metrics from audit events + graph state.
 *
 * Metrics:
 *   bcsf_score_avg       — avg BCSF traceability score across all features (green >=70, yellow >=40)
 *   snf_quality_avg      — avg SNF quality score (green >=75, yellow >=50)
 *   critical_tier_pct    — % features classified Critical (green <=10, yellow <=25; lower is better)
 *   constraint_coverage  — % scenarios that have at least one constraint backing (green >=70, yellow >=40)
 *   review_linkage_rate  — % review ops where metadata.linked === true (green >=80, yellow >=50)
 *   scenario_depth_avg   — avg scenarios per feature (green >=5, yellow >=3)
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AuditEvent } from "./audit-logger.js";
import type { SpecFragment, SpecNode, ConstraintNode } from "../interfaces/index.js";
import { checkSNF } from "../snf/checker.js";
import { computeSNFScore } from "../snf/scorer.js";
import { logger } from "../../utils/logger.js";

const MODULE = "core/observe/metrics";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type MetricStatus = "green" | "yellow" | "red";

export interface MetricResult {
  readonly name: string;
  readonly description: string;
  readonly value: number;
  readonly unit: string;
  readonly status: MetricStatus;
  readonly threshold: { readonly green: number; readonly yellow: number };
  readonly message: string;
}

export interface HealthReport {
  readonly generatedAt: string;
  readonly projectRoot: string;
  readonly overallStatus: MetricStatus;
  readonly metrics: readonly MetricResult[];
  readonly intentSatisfied: boolean;
}

// ---------------------------------------------------------------------------
// Threshold constants
// ---------------------------------------------------------------------------

const THRESHOLDS = {
  bcsf_score_avg:      { green: 70, yellow: 40 },
  snf_quality_avg:     { green: 75, yellow: 50 },
  critical_tier_pct:   { green: 10, yellow: 25 },  // inverted: lower is better
  constraint_coverage: { green: 70, yellow: 40 },
  review_linkage_rate: { green: 80, yellow: 50 },
  scenario_depth_avg:  { green: 5,  yellow: 3  },
} as const;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function statusForRegular(value: number, green: number, yellow: number): MetricStatus {
  if (value >= green) return "green";
  if (value >= yellow) return "yellow";
  return "red";
}

function statusForInverted(value: number, green: number, yellow: number): MetricStatus {
  if (value <= green) return "green";
  if (value <= yellow) return "yellow";
  return "red";
}

function worstStatus(statuses: readonly MetricStatus[]): MetricStatus {
  if (statuses.includes("red")) return "red";
  if (statuses.includes("yellow")) return "yellow";
  return "green";
}

function loadFragments(projectRoot: string): readonly SpecFragment[] {
  const specsDir = join(projectRoot, "specs");
  if (!existsSync(specsDir)) return [];

  const fragments: SpecFragment[] = [];

  let entries: string[];
  try {
    entries = readdirSync(specsDir);
  } catch {
    return [];
  }

  for (const entry of entries) {
    const fragPath = join(specsDir, entry, ".amble", "fragment.json");
    if (!existsSync(fragPath)) continue;
    try {
      const raw = readFileSync(fragPath, "utf-8") as string;
      fragments.push(JSON.parse(raw) as SpecFragment);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(MODULE, "Could not read fragment", { feature: entry, error: msg });
    }
  }

  return fragments;
}

interface ClassificationsIndex {
  readonly schema_version: number;
  readonly generatedAt: string;
  readonly classifications: Record<string, { readonly tier: string; readonly confidence: number }>;
}

function loadClassifications(projectRoot: string): ClassificationsIndex | null {
  const path = join(projectRoot, "specs", ".amble", "classifications.json");
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf-8") as string) as ClassificationsIndex;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Per-metric computation
// ---------------------------------------------------------------------------

/**
 * Per-feature BCSF score: % of scenarios that have at least one constraint
 * in that feature's appliesTo list. Averaged across all features.
 *
 * This differs from constraint_coverage (global %) by weighting each feature
 * equally regardless of scenario count — one sparse feature won't drag down
 * a healthy portfolio.
 */
function bcsfScoreForFragment(fragment: SpecFragment): number {
  const scenarios = fragment.nodes.filter((n) => n.type === "scenario");
  if (scenarios.length === 0) return 100; // no scenarios → nothing to violate

  const constraints = fragment.nodes.filter(
    (n): n is ConstraintNode => n.type === "constraint",
  );
  const coveredIds = new Set<string>();
  for (const c of constraints) {
    for (const sid of c.appliesTo) {
      coveredIds.add(sid);
    }
  }

  const covered = scenarios.filter((s) => coveredIds.has(s.id)).length;
  return Math.round((covered / scenarios.length) * 100);
}

function computeBcsfScoreAvg(fragments: readonly SpecFragment[]): MetricResult {
  const t = THRESHOLDS.bcsf_score_avg;

  if (fragments.length === 0) {
    return {
      name: "bcsf_score_avg",
      description: "Average BCSF traceability score across all features (poor/acceptable/good)",
      value: 0,
      unit: "/100",
      status: "yellow",
      threshold: t,
      message: "No data yet",
    };
  }

  const scores = fragments.map(bcsfScoreForFragment);
  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  const status = statusForRegular(avg, t.green, t.yellow);

  return {
    name: "bcsf_score_avg",
    description: "Average BCSF traceability score across all features (poor/acceptable/good)",
    value: avg,
    unit: "/100",
    status,
    threshold: t,
    message: `Average BCSF traceability score across ${fragments.length} feature(s)`,
  };
}

function computeSnfQualityAvg(fragments: readonly SpecFragment[]): MetricResult {
  const t = THRESHOLDS.snf_quality_avg;

  if (fragments.length === 0) {
    return {
      name: "snf_quality_avg",
      description: "Average SNF quality score across all features",
      value: 0,
      unit: "/100",
      status: "yellow",
      threshold: t,
      message: "No data yet",
    };
  }

  const scores = fragments.map((f) => computeSNFScore(checkSNF(f)).overall);
  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  const status = statusForRegular(avg, t.green, t.yellow);

  return {
    name: "snf_quality_avg",
    description: "Average SNF quality score across all features",
    value: avg,
    unit: "/100",
    status,
    threshold: t,
    message: `Average spec quality score across ${fragments.length} feature(s)`,
  };
}

function computeCriticalTierPct(projectRoot: string): MetricResult {
  const t = THRESHOLDS.critical_tier_pct;
  const index = loadClassifications(projectRoot);

  if (!index) {
    return {
      name: "critical_tier_pct",
      description: "Percentage of features classified as Critical risk tier",
      value: 0,
      unit: "%",
      status: "yellow",
      threshold: t,
      message: "No data yet",
    };
  }

  const entries = Object.values(index.classifications);
  if (entries.length === 0) {
    return {
      name: "critical_tier_pct",
      description: "Percentage of features classified as Critical risk tier",
      value: 0,
      unit: "%",
      status: "green",
      threshold: t,
      message: "No features classified yet",
    };
  }

  const criticalCount = entries.filter((e) => e.tier === "Critical").length;
  const pct = Math.round((criticalCount / entries.length) * 100);
  const status = statusForInverted(pct, t.green, t.yellow);

  return {
    name: "critical_tier_pct",
    description: "Percentage of features classified as Critical risk tier",
    value: pct,
    unit: "%",
    status,
    threshold: t,
    message: `${pct}% features classified Critical (threshold: ≤${t.green}%)`,
  };
}

function computeConstraintCoverage(fragments: readonly SpecFragment[]): MetricResult {
  const t = THRESHOLDS.constraint_coverage;

  if (fragments.length === 0) {
    return {
      name: "constraint_coverage",
      description: "Percentage of scenarios that have constraint backing",
      value: 0,
      unit: "%",
      status: "yellow",
      threshold: t,
      message: "No data yet",
    };
  }

  let totalScenarios = 0;
  let coveredScenarios = 0;

  for (const fragment of fragments) {
    const scenarios = fragment.nodes.filter((n): n is SpecNode & { type: "scenario" } => n.type === "scenario");
    const constraints = fragment.nodes.filter((n): n is ConstraintNode => n.type === "constraint");

    const coveredIds = new Set<string>();
    for (const c of constraints) {
      for (const sid of c.appliesTo) {
        coveredIds.add(sid);
      }
    }

    totalScenarios += scenarios.length;
    coveredScenarios += scenarios.filter((s) => coveredIds.has(s.id)).length;
  }

  if (totalScenarios === 0) {
    return {
      name: "constraint_coverage",
      description: "Percentage of scenarios that have constraint backing",
      value: 0,
      unit: "%",
      status: "yellow",
      threshold: t,
      message: "No scenarios found",
    };
  }

  const pct = Math.round((coveredScenarios / totalScenarios) * 100);
  const status = statusForRegular(pct, t.green, t.yellow);

  return {
    name: "constraint_coverage",
    description: "Percentage of scenarios that have constraint backing",
    value: pct,
    unit: "%",
    status,
    threshold: t,
    message: `${pct}% of scenarios have constraint backing`,
  };
}

function computeReviewLinkageRate(events: readonly AuditEvent[]): MetricResult {
  const t = THRESHOLDS.review_linkage_rate;
  const reviewEvents = events.filter((e) => e.operation === "review");

  if (reviewEvents.length === 0) {
    return {
      name: "review_linkage_rate",
      description: "Percentage of code reviews linked to a specification",
      value: 0,
      unit: "%",
      status: "yellow",
      threshold: t,
      message: "No data yet",
    };
  }

  const linked = reviewEvents.filter((e) => e.metadata["linked"] === true).length;
  const pct = Math.round((linked / reviewEvents.length) * 100);
  const status = statusForRegular(pct, t.green, t.yellow);

  return {
    name: "review_linkage_rate",
    description: "Percentage of code reviews linked to a specification",
    value: pct,
    unit: "%",
    status,
    threshold: t,
    message: `${pct}% of reviews linked file to spec`,
  };
}

function computeScenarioDepthAvg(fragments: readonly SpecFragment[]): MetricResult {
  const t = THRESHOLDS.scenario_depth_avg;

  if (fragments.length === 0) {
    return {
      name: "scenario_depth_avg",
      description: "Average number of scenarios per feature",
      value: 0,
      unit: "scenarios/feature",
      status: "yellow",
      threshold: t,
      message: "No data yet",
    };
  }

  const depths = fragments.map(
    (f) => f.nodes.filter((n) => n.type === "scenario").length,
  );
  const avg = Math.round((depths.reduce((a, b) => a + b, 0) / depths.length) * 10) / 10;
  const status = statusForRegular(avg, t.green, t.yellow);

  return {
    name: "scenario_depth_avg",
    description: "Average number of scenarios per feature",
    value: avg,
    unit: "scenarios/feature",
    status,
    threshold: t,
    message: `Average scenarios per feature: ${avg}`,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function computeHealthReport(
  projectRoot: string,
  events: readonly AuditEvent[],
): HealthReport {
  const fragments = loadFragments(projectRoot);

  const metrics: readonly MetricResult[] = [
    computeBcsfScoreAvg(fragments),
    computeSnfQualityAvg(fragments),
    computeCriticalTierPct(projectRoot),
    computeConstraintCoverage(fragments),
    computeReviewLinkageRate(events),
    computeScenarioDepthAvg(fragments),
  ];

  for (const metric of metrics) {
    logger.debug(MODULE, "Metric evaluated", { name: metric.name, value: metric.value, status: metric.status });
  }

  const overallStatus = worstStatus(metrics.map((m) => m.status));
  const intentSatisfied = metrics.every((m) => m.status === "green");

  logger.debug(MODULE, "Health report complete", { overallStatus, intentSatisfied, metricCount: metrics.length });
  return {
    generatedAt: new Date().toISOString(),
    projectRoot,
    overallStatus,
    metrics,
    intentSatisfied,
  };
}
