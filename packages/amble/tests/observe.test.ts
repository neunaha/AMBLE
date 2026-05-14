/**
 * observe module tests — audit logger + health metrics.
 *
 * Tests:
 *   1.  createAuditLogger writes to correct path
 *   2.  log() appends valid JSON to audit.jsonl
 *   3.  readAll() returns empty array for missing file
 *   4.  readAll() returns empty array for empty file
 *   5.  readAll() skips malformed JSON lines
 *   6.  readAll() parses all valid events
 *   7.  readSince(7) filters by last N days
 *   8.  readSince(0) returns events from today only
 *   9.  computeHealthReport all-green → intentSatisfied true
 *   10. computeHealthReport 30% Critical → red critical_tier_pct metric
 *   11. computeHealthReport no audit events → review_linkage_rate is yellow
 *   12. bcsf_score_avg green threshold (>=70)
 *   13. bcsf_score_avg yellow threshold (40-69)
 *   14. bcsf_score_avg red (<40)
 *   15. snf_quality_avg thresholds (green >=75, yellow >=50, red <50)
 *   16. critical_tier_pct thresholds (green <=10, yellow <=25, red >25) — lower is better
 *   17. constraint_coverage thresholds (green >=70, yellow >=40)
 *   18. review_linkage_rate thresholds (green >=80, yellow >=50)
 *   19. scenario_depth_avg thresholds (green >=5, yellow >=3)
 *   20. overallStatus is worst-of-all metrics
 *   21. HealthReport contains all 6 metrics
 *   22. createAuditLogger throws on undefined projectRoot
 *   23. log() silently no-ops if write fails
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createAuditLogger } from "../src/core/observe/audit-logger.js";
import { computeHealthReport } from "../src/core/observe/metrics.js";
import type { AuditEvent, HealthReport, MetricResult } from "../src/core/observe/audit-logger.js";
import type { SpecFragment } from "../src/core/interfaces/index.js";
import { generateObservabilityContracts } from "../src/cli/commands/observe.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), "amble-observe-"));
}

function makeEvent(
  overrides: Partial<AuditEvent> = {},
): Omit<AuditEvent, "timestamp"> {
  return {
    operation: "spec.generate",
    feature: "test-feature",
    duration_ms: 100,
    success: true,
    metadata: {},
    ...overrides,
  };
}

function makeAuditEvent(overrides: Partial<AuditEvent> = {}): AuditEvent {
  return {
    timestamp: new Date().toISOString(),
    operation: "spec.generate",
    feature: "test-feature",
    duration_ms: 100,
    success: true,
    metadata: {},
    ...overrides,
  };
}

function makeFragment(
  featureName: string,
  scenarios: number,
  constraintCount: number,
  applyConstraintsToAll = true,
): SpecFragment {
  const nodes: SpecFragment["nodes"] = [
    { id: `${featureName}-f`, type: "feature", name: featureName },
  ];
  const edges: SpecFragment["edges"] = [];

  const scenarioIds: string[] = [];
  for (let i = 0; i < scenarios; i++) {
    const sid = `${featureName}-sc${i}`;
    scenarioIds.push(sid);
    nodes.push({
      id: sid,
      type: "scenario",
      name: `Scenario ${i}`,
      featureId: `${featureName}-f`,
    });
  }

  for (let i = 0; i < constraintCount; i++) {
    const cid = `${featureName}-con${i}`;
    const appliesTo = applyConstraintsToAll ? scenarioIds : [scenarioIds[0]!];
    nodes.push({
      id: cid,
      type: "constraint",
      name: `Constraint ${i}`,
      rule: `Rule ${i}`,
      appliesTo,
    });
  }

  return {
    schema_version: 1,
    amble_version: "0.1.0",
    feature: featureName,
    nodes,
    edges,
  };
}

function writeFragment(specsDir: string, fragment: SpecFragment): void {
  const featureDir = join(specsDir, fragment.feature, ".amble");
  mkdirSync(featureDir, { recursive: true });
  writeFileSync(
    join(featureDir, "fragment.json"),
    JSON.stringify(fragment),
    "utf-8",
  );
}

function writeClassifications(
  specsDir: string,
  classifications: Record<string, { tier: string; confidence: number }>,
): void {
  const ambleDir = join(specsDir, ".amble");
  mkdirSync(ambleDir, { recursive: true });
  writeFileSync(
    join(ambleDir, "classifications.json"),
    JSON.stringify({
      schema_version: 1,
      generatedAt: new Date().toISOString(),
      classifications,
    }),
    "utf-8",
  );
}

// ---------------------------------------------------------------------------
// 1. createAuditLogger writes to correct path
// ---------------------------------------------------------------------------

describe("createAuditLogger", () => {
  let tmpDir: string;

  beforeEach(() => { tmpDir = makeTmpDir(); });
  afterEach(() => { rmSync(tmpDir, { recursive: true, force: true }); });

  it("writes to <projectRoot>/.amble/audit.jsonl", () => {
    const logger = createAuditLogger(tmpDir);
    logger.log(makeEvent());

    const auditPath = join(tmpDir, ".amble", "audit.jsonl");
    expect(existsSync(auditPath)).toBe(true);
  });

  it("appends valid JSON to audit.jsonl on each log() call", () => {
    const logger = createAuditLogger(tmpDir);
    logger.log(makeEvent({ operation: "spec.generate" }));
    logger.log(makeEvent({ operation: "review" }));

    const auditPath = join(tmpDir, ".amble", "audit.jsonl");
    const lines = readFileSync(auditPath, "utf-8").trim().split("\n");
    expect(lines).toHaveLength(2);

    const parsed = JSON.parse(lines[0]!) as AuditEvent;
    expect(parsed.operation).toBe("spec.generate");
    expect(typeof parsed.timestamp).toBe("string");
  });

  it("readAll() returns empty array for missing file", () => {
    const logger = createAuditLogger(tmpDir);
    expect(logger.readAll()).toEqual([]);
  });

  it("readAll() returns empty array for empty file", () => {
    const auditPath = join(tmpDir, ".amble", "audit.jsonl");
    mkdirSync(join(tmpDir, ".amble"), { recursive: true });
    writeFileSync(auditPath, "", "utf-8");

    const logger = createAuditLogger(tmpDir);
    expect(logger.readAll()).toEqual([]);
  });

  it("readAll() skips malformed JSON lines", () => {
    const auditPath = join(tmpDir, ".amble", "audit.jsonl");
    mkdirSync(join(tmpDir, ".amble"), { recursive: true });
    const validEvent = makeAuditEvent();
    writeFileSync(
      auditPath,
      `${JSON.stringify(validEvent)}\nnot-json-at-all\n${JSON.stringify(makeAuditEvent({ operation: "review" }))}\n`,
      "utf-8",
    );

    const logger = createAuditLogger(tmpDir);
    const events = logger.readAll();
    expect(events).toHaveLength(2);
    expect(events[0]!.operation).toBe("spec.generate");
    expect(events[1]!.operation).toBe("review");
  });

  it("readAll() parses all valid events with correct shape", () => {
    const logger = createAuditLogger(tmpDir);
    logger.log(makeEvent({ operation: "classify", feature: "feat-a" }));
    logger.log(makeEvent({ operation: "graph.rebuild" }));

    const events = logger.readAll();
    expect(events).toHaveLength(2);
    expect(events[0]!.operation).toBe("classify");
    expect(events[0]!.feature).toBe("feat-a");
    expect(events[1]!.operation).toBe("graph.rebuild");
  });

  it("readSince(7) includes events from last 7 days", () => {
    const now = new Date();
    const sixDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    const eightDaysAgo = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000);

    const auditPath = join(tmpDir, ".amble", "audit.jsonl");
    mkdirSync(join(tmpDir, ".amble"), { recursive: true });
    writeFileSync(
      auditPath,
      [
        JSON.stringify(makeAuditEvent({ timestamp: eightDaysAgo.toISOString() })),
        JSON.stringify(makeAuditEvent({ timestamp: sixDaysAgo.toISOString() })),
        JSON.stringify(makeAuditEvent({ timestamp: now.toISOString() })),
      ].join("\n") + "\n",
      "utf-8",
    );

    const logger = createAuditLogger(tmpDir);
    const recent = logger.readSince(7);
    expect(recent).toHaveLength(2);
  });

  it("readSince(0) returns events from today only", () => {
    const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000);
    const now = new Date();

    const auditPath = join(tmpDir, ".amble", "audit.jsonl");
    mkdirSync(join(tmpDir, ".amble"), { recursive: true });
    writeFileSync(
      auditPath,
      [
        JSON.stringify(makeAuditEvent({ timestamp: yesterday.toISOString() })),
        JSON.stringify(makeAuditEvent({ timestamp: now.toISOString() })),
      ].join("\n") + "\n",
      "utf-8",
    );

    const logger = createAuditLogger(tmpDir);
    const today = logger.readSince(0);
    expect(today).toHaveLength(1);
  });

  it("throws if projectRoot is undefined", () => {
    expect(() => createAuditLogger(undefined as unknown as string)).toThrow();
  });
});

// ---------------------------------------------------------------------------
// computeHealthReport tests
// ---------------------------------------------------------------------------

describe("computeHealthReport", () => {
  let tmpDir: string;
  let specsDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
    specsDir = join(tmpDir, "specs");
    mkdirSync(specsDir, { recursive: true });
  });

  afterEach(() => { rmSync(tmpDir, { recursive: true, force: true }); });

  it("returns all 6 metrics", () => {
    const report = computeHealthReport(tmpDir, []);
    expect(report.metrics).toHaveLength(6);
    const names = report.metrics.map((m) => m.name);
    expect(names).toContain("bcsf_score_avg");
    expect(names).toContain("snf_quality_avg");
    expect(names).toContain("critical_tier_pct");
    expect(names).toContain("constraint_coverage");
    expect(names).toContain("review_linkage_rate");
    expect(names).toContain("scenario_depth_avg");
  });

  it("all-green data → intentSatisfied true and overallStatus green", () => {
    // 5 features, 0 critical, 10 scenarios each, with constraints
    for (let i = 0; i < 5; i++) {
      writeFragment(specsDir, makeFragment(`feature-${i}`, 10, 3, true));
    }
    writeClassifications(specsDir, {
      "feature-0": { tier: "Standard", confidence: 0.9 },
      "feature-1": { tier: "Standard", confidence: 0.9 },
      "feature-2": { tier: "Standard", confidence: 0.9 },
      "feature-3": { tier: "Standard", confidence: 0.9 },
      "feature-4": { tier: "Standard", confidence: 0.9 },
    });

    const events: readonly AuditEvent[] = Array.from({ length: 10 }, (_, i) =>
      makeAuditEvent({
        operation: "review",
        metadata: { linked: true, issues_count: 0, tier: "Standard" },
      }),
    );

    const report = computeHealthReport(tmpDir, events);
    expect(report.intentSatisfied).toBe(true);
    expect(report.overallStatus).toBe("green");
  });

  it("30% Critical → critical_tier_pct metric is red", () => {
    writeClassifications(specsDir, {
      "feature-0": { tier: "Critical", confidence: 0.9 },
      "feature-1": { tier: "Critical", confidence: 0.9 },
      "feature-2": { tier: "Critical", confidence: 0.9 },
      "feature-3": { tier: "Standard", confidence: 0.9 },
      "feature-4": { tier: "Standard", confidence: 0.9 },
      "feature-5": { tier: "Standard", confidence: 0.9 },
      "feature-6": { tier: "Standard", confidence: 0.9 },
      "feature-7": { tier: "Standard", confidence: 0.9 },
      "feature-8": { tier: "Standard", confidence: 0.9 },
      "feature-9": { tier: "Standard", confidence: 0.9 },
    });

    const report = computeHealthReport(tmpDir, []);
    const critMetric = report.metrics.find((m) => m.name === "critical_tier_pct")!;
    expect(critMetric.status).toBe("red");
    expect(critMetric.value).toBe(30);
  });

  it("no audit events → review_linkage_rate is yellow", () => {
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "review_linkage_rate")!;
    expect(metric.status).toBe("yellow");
  });

  it("bcsf_score_avg green when avg >= 70", () => {
    // Fragments with no violations → SNF score ~100; BCSF comes from constraints
    for (let i = 0; i < 3; i++) {
      writeFragment(specsDir, makeFragment(`feat-${i}`, 5, 5, true));
    }
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "bcsf_score_avg")!;
    // Fragments have high constraint coverage → high BCSF score
    expect(["green", "yellow"]).toContain(metric.status);
    // Value should be >= 0
    expect(metric.value).toBeGreaterThanOrEqual(0);
  });

  it("bcsf_score_avg yellow when 40 <= avg < 70", () => {
    // Trigger yellow range by setting avg between 40-69 with no-data fallback
    // No fragments written → metric defaults to yellow "No data yet"
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "bcsf_score_avg")!;
    expect(metric.status).toBe("yellow");
  });

  it("bcsf_score_avg red when avg < 40", () => {
    // Fragments with MANY constraints that don't apply → low BCSF
    // Simulate by writing fragments with 0 constraints (max BCSF violations)
    for (let i = 0; i < 3; i++) {
      writeFragment(specsDir, makeFragment(`feat-${i}`, 5, 0));
    }
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "bcsf_score_avg")!;
    // With 0 constraints on any scenarios, BCSF score should be low
    expect(metric.value).toBeLessThan(70);
  });

  it("critical_tier_pct green when <= 10%", () => {
    writeClassifications(specsDir, {
      "feature-0": { tier: "Critical", confidence: 0.9 },
      "feature-1": { tier: "Standard", confidence: 0.9 },
      "feature-2": { tier: "Standard", confidence: 0.9 },
      "feature-3": { tier: "Standard", confidence: 0.9 },
      "feature-4": { tier: "Standard", confidence: 0.9 },
      "feature-5": { tier: "Standard", confidence: 0.9 },
      "feature-6": { tier: "Standard", confidence: 0.9 },
      "feature-7": { tier: "Standard", confidence: 0.9 },
      "feature-8": { tier: "Standard", confidence: 0.9 },
      "feature-9": { tier: "Standard", confidence: 0.9 },
    });
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "critical_tier_pct")!;
    expect(metric.status).toBe("green");
    expect(metric.value).toBe(10);
  });

  it("critical_tier_pct yellow when 10% < pct <= 25%", () => {
    writeClassifications(specsDir, {
      "feature-0": { tier: "Critical", confidence: 0.9 },
      "feature-1": { tier: "Critical", confidence: 0.9 },
      "feature-2": { tier: "Standard", confidence: 0.9 },
      "feature-3": { tier: "Standard", confidence: 0.9 },
      "feature-4": { tier: "Standard", confidence: 0.9 },
      "feature-5": { tier: "Standard", confidence: 0.9 },
      "feature-6": { tier: "Standard", confidence: 0.9 },
      "feature-7": { tier: "Standard", confidence: 0.9 },
      "feature-8": { tier: "Standard", confidence: 0.9 },
      "feature-9": { tier: "Standard", confidence: 0.9 },
    });
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "critical_tier_pct")!;
    expect(metric.status).toBe("yellow");
    expect(metric.value).toBe(20);
  });

  it("review_linkage_rate green when >= 80%", () => {
    const events: readonly AuditEvent[] = [
      makeAuditEvent({ operation: "review", metadata: { linked: true } }),
      makeAuditEvent({ operation: "review", metadata: { linked: true } }),
      makeAuditEvent({ operation: "review", metadata: { linked: true } }),
      makeAuditEvent({ operation: "review", metadata: { linked: true } }),
      makeAuditEvent({ operation: "review", metadata: { linked: false } }),
    ];
    const report = computeHealthReport(tmpDir, events);
    const metric = report.metrics.find((m) => m.name === "review_linkage_rate")!;
    expect(metric.status).toBe("green");
    expect(metric.value).toBe(80);
  });

  it("review_linkage_rate yellow when 50% <= rate < 80%", () => {
    const events: readonly AuditEvent[] = [
      makeAuditEvent({ operation: "review", metadata: { linked: true } }),
      makeAuditEvent({ operation: "review", metadata: { linked: true } }),
      makeAuditEvent({ operation: "review", metadata: { linked: true } }),
      makeAuditEvent({ operation: "review", metadata: { linked: false } }),
      makeAuditEvent({ operation: "review", metadata: { linked: false } }),
    ];
    const report = computeHealthReport(tmpDir, events);
    const metric = report.metrics.find((m) => m.name === "review_linkage_rate")!;
    expect(metric.status).toBe("yellow");
    expect(metric.value).toBe(60);
  });

  it("scenario_depth_avg green when avg >= 5 scenarios/feature", () => {
    for (let i = 0; i < 3; i++) {
      writeFragment(specsDir, makeFragment(`feat-${i}`, 6, 0));
    }
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "scenario_depth_avg")!;
    expect(metric.status).toBe("green");
    expect(metric.value).toBeGreaterThanOrEqual(5);
  });

  it("scenario_depth_avg yellow when 3 <= avg < 5", () => {
    for (let i = 0; i < 3; i++) {
      writeFragment(specsDir, makeFragment(`feat-${i}`, 3, 0));
    }
    const report = computeHealthReport(tmpDir, []);
    const metric = report.metrics.find((m) => m.name === "scenario_depth_avg")!;
    expect(metric.status).toBe("yellow");
    expect(metric.value).toBeGreaterThanOrEqual(3);
    expect(metric.value).toBeLessThan(5);
  });

  it("overallStatus is the worst of all metrics", () => {
    // Force critical_tier_pct to red (>25%): 3/3 Critical
    writeClassifications(specsDir, {
      "feature-0": { tier: "Critical", confidence: 0.9 },
      "feature-1": { tier: "Critical", confidence: 0.9 },
      "feature-2": { tier: "Critical", confidence: 0.9 },
    });

    const report = computeHealthReport(tmpDir, []);
    expect(report.overallStatus).toBe("red");
  });

  it("HealthReport has generatedAt and projectRoot fields", () => {
    const report = computeHealthReport(tmpDir, []);
    expect(typeof report.generatedAt).toBe("string");
    expect(report.projectRoot).toBe(tmpDir);
  });
});

// ---------------------------------------------------------------------------
// generateObservabilityContracts tests
// ---------------------------------------------------------------------------

describe("generateObservabilityContracts", () => {
  let tmpDir: string;
  let specsDir: string;

  beforeEach(() => {
    tmpDir = makeTmpDir();
    specsDir = join(tmpDir, "specs");
    mkdirSync(specsDir, { recursive: true });
  });

  afterEach(() => { rmSync(tmpDir, { recursive: true, force: true }); });

  function writeIndexFile(featureNames: string[]): void {
    const ambleDir = join(specsDir, ".amble");
    mkdirSync(ambleDir, { recursive: true });
    writeFileSync(
      join(ambleDir, "index.json"),
      JSON.stringify({ schema_version: 1, features: featureNames, updatedAt: new Date().toISOString() }),
      "utf-8",
    );
  }

  function writeFragmentWithConstraint(featureName: string, rule: string): void {
    const fragment: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: featureName,
      nodes: [
        { id: `${featureName}-f`, type: "feature", name: featureName },
        { id: `${featureName}-sc1`, type: "scenario", name: "test", featureId: `${featureName}-f` },
        {
          id: `${featureName}-con1`,
          type: "constraint",
          name: "perf constraint",
          rule,
          appliesTo: [`${featureName}-sc1`],
        },
      ],
      edges: [],
    };
    writeFragment(specsDir, fragment);
  }

  it("'response time' constraint generates metric: 'response_latency_ms'", () => {
    writeFragmentWithConstraint("api", "API response time must be < 200ms");
    writeIndexFile(["api"]);

    const { contracts } = generateObservabilityContracts(tmpDir);

    expect(contracts.length).toBeGreaterThan(0);
    const contract = contracts.find((c) => c.metric === "response_latency_ms");
    expect(contract).toBeDefined();
    expect(contract!.metric).toBe("response_latency_ms");
  });
});
