/**
 * SNF checker, scorer, and suggestions tests.
 */

import { describe, it, expect } from "vitest";
import { checkSNF, validateSNF } from "../src/core/snf/checker.js";
import { computeSNFScore } from "../src/core/snf/scorer.js";
import { getSuggestion } from "../src/core/snf/suggestions.js";
import { formatViolationLine } from "../src/cli/commands/validate.js";
import type { SpecFragment, GraphEdge } from "../src/core/interfaces/index.js";

// ---------------------------------------------------------------------------
// Test helper
// ---------------------------------------------------------------------------

function makeFragment(
  featureName: string,
  scenarios: Array<{
    id: string;
    name: string;
    steps: Array<{ id: string; keyword: "Given" | "When" | "Then" | "And" | "But"; text: string }>;
    constraintIds?: string[];
  }>,
): SpecFragment {
  const nodes: SpecFragment["nodes"] = [
    { id: "f1", type: "feature", name: featureName },
  ];
  const edges: SpecFragment["edges"] = [];

  for (const sc of scenarios) {
    nodes.push({ id: sc.id, type: "scenario", name: sc.name, featureId: "f1" });
    for (const step of sc.steps) {
      nodes.push({ id: step.id, type: "step", keyword: step.keyword, text: step.text, scenarioId: sc.id });
    }
    for (const cid of sc.constraintIds ?? []) {
      nodes.push({ id: cid, type: "constraint", name: cid, rule: "test rule", appliesTo: [sc.id] });
      const thenStep = sc.steps.find((s) => s.keyword === "Then");
      if (thenStep) {
        (edges as GraphEdge[]).push({ id: `edge-${thenStep.id}-${cid}`, type: "REFERENCES", source: thenStep.id, target: cid });
      }
    }
  }

  return { schema_version: 1, amble_version: "0.1.0", feature: featureName, nodes, edges };
}

// ---------------------------------------------------------------------------
// 1SNF tests
// ---------------------------------------------------------------------------

describe("checkSNF — 1SNF", () => {
  it("detects 1SNF violation when scenario has 2 explicit When steps", () => {
    const fragment = makeFragment("multi-action", [
      {
        id: "sc1",
        name: "User performs two actions",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is logged in" },
          { id: "s2", keyword: "When", text: "the user clicks submit" },
          { id: "s3", keyword: "When", text: "the user confirms the action" },
          { id: "s4", keyword: "Then", text: "the system processes the request" },
        ],
      },
    ]);
    const result = checkSNF(fragment);
    const snf1violations = result.violations.filter((v) => v.type === "1SNF" && v.definitive);
    expect(snf1violations.length).toBeGreaterThan(0);
    expect(result.counts.snf1).toBeGreaterThan(0);
  });

  it("does not flag 1SNF when scenario has 1 When and multiple And steps", () => {
    const fragment = makeFragment("single-action", [
      {
        id: "sc1",
        name: "User submits form",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is on the form page" },
          { id: "s2", keyword: "When", text: "the user fills in the form" },
          { id: "s3", keyword: "And", text: "the user clicks submit" },
          { id: "s4", keyword: "Then", text: "the form is submitted" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const definitiveSnf1 = result.violations.filter((v) => v.type === "1SNF" && v.definitive);
    expect(definitiveSnf1.length).toBe(0);
  });

  it("detects 1SNF name heuristic when scenario name has ' and ' with verb phrase", () => {
    const fragment = makeFragment("packed-behavior", [
      {
        id: "sc1",
        name: "User logs in and views dashboard",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is on the login page" },
          { id: "s2", keyword: "When", text: "the user submits credentials" },
          { id: "s3", keyword: "Then", text: "the user is authenticated" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const heuristicSnf1 = result.violations.filter((v) => v.type === "1SNF" && !v.definitive);
    expect(heuristicSnf1.length).toBeGreaterThan(0);
  });

  it("does not flag 1SNF name heuristic for scenario without ' and '", () => {
    const fragment = makeFragment("clean-scenario", [
      {
        id: "sc1",
        name: "User logs in",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is on the login page" },
          { id: "s2", keyword: "When", text: "the user submits credentials" },
          { id: "s3", keyword: "Then", text: "the user is authenticated" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const snf1Violations = result.violations.filter((v) => v.type === "1SNF");
    expect(snf1Violations.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// BCSF tests
// ---------------------------------------------------------------------------

describe("checkSNF — BCSF", () => {
  it("detects BCSF violation when Then step has no REFERENCES edge to constraint", () => {
    const fragment = makeFragment("untraced-assertion", [
      {
        id: "sc1",
        name: "User completes checkout",
        steps: [
          { id: "s1", keyword: "Given", text: "the user has items in their cart" },
          { id: "s2", keyword: "When", text: "the user clicks checkout" },
          { id: "s3", keyword: "Then", text: "the order total is calculated correctly" },
        ],
        // No constraintIds — no REFERENCES edge
      },
    ]);
    const result = checkSNF(fragment);
    const bcsfViolations = result.violations.filter((v) => v.type === "BCSF");
    expect(bcsfViolations.length).toBeGreaterThan(0);
    expect(bcsfViolations[0]!.definitive).toBe(true);
  });

  it("does not flag BCSF when Then step has a REFERENCES edge to a constraint", () => {
    const fragment = makeFragment("traced-assertion", [
      {
        id: "sc1",
        name: "User completes checkout",
        steps: [
          { id: "s1", keyword: "Given", text: "the user has items in their cart" },
          { id: "s2", keyword: "When", text: "the user clicks checkout" },
          { id: "s3", keyword: "Then", text: "the order total is calculated correctly" },
        ],
        constraintIds: ["order_total_constraint"],
      },
    ]);
    const result = checkSNF(fragment);
    const bcsfViolations = result.violations.filter((v) => v.type === "BCSF");
    expect(bcsfViolations.length).toBe(0);
  });

  it("does not flag BCSF when scenario has no Then steps", () => {
    const fragment = makeFragment("no-then", [
      {
        id: "sc1",
        name: "User navigates to home",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is authenticated" },
          { id: "s2", keyword: "When", text: "the user clicks home" },
        ],
      },
    ]);
    const result = checkSNF(fragment);
    const bcsfViolations = result.violations.filter((v) => v.type === "BCSF");
    expect(bcsfViolations.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 3SNF tests
// ---------------------------------------------------------------------------

describe("checkSNF — 3SNF", () => {
  it("detects 3SNF violation when Given step contains modal verb 'must'", () => {
    const fragment = makeFragment("modal-given", [
      {
        id: "sc1",
        name: "User submits form",
        steps: [
          { id: "s1", keyword: "Given", text: "the user must have a verified email address" },
          { id: "s2", keyword: "When", text: "the user submits the form" },
          { id: "s3", keyword: "Then", text: "the form is processed" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const snf3Violations = result.violations.filter((v) => v.type === "3SNF");
    expect(snf3Violations.length).toBeGreaterThan(0);
  });

  it("does not flag 3SNF when Given step has no modal verbs", () => {
    const fragment = makeFragment("clean-given", [
      {
        id: "sc1",
        name: "User submits form",
        steps: [
          { id: "s1", keyword: "Given", text: "the user has a verified email address" },
          { id: "s2", keyword: "When", text: "the user submits the form" },
          { id: "s3", keyword: "Then", text: "the form is processed" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const snf3Violations = result.violations.filter((v) => v.type === "3SNF");
    expect(snf3Violations.length).toBe(0);
  });

  it("does not flag 3SNF for modal verb in a When step", () => {
    const fragment = makeFragment("modal-when", [
      {
        id: "sc1",
        name: "User submits order",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is on the order page" },
          { id: "s2", keyword: "When", text: "the user must confirm the order" },
          { id: "s3", keyword: "Then", text: "the order is placed" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const snf3Violations = result.violations.filter((v) => v.type === "3SNF");
    expect(snf3Violations.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// SNF Scorer tests
// ---------------------------------------------------------------------------

describe("computeSNFScore", () => {
  it("returns score 100 and grade good for a fragment with no violations", () => {
    const fragment = makeFragment("clean-feature", [
      {
        id: "sc1",
        name: "User performs action",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is logged in" },
          { id: "s2", keyword: "When", text: "the user performs an action" },
          { id: "s3", keyword: "Then", text: "the result is shown" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const checkResult = checkSNF(fragment);
    const score = computeSNFScore(checkResult);
    expect(score.overall).toBe(100);
    expect(score.grade).toBe("good");
  });

  it("deducts 15 for definitive 1SNF and 12 for BCSF → score 73 grade good", () => {
    // A scenario with 2 When steps (definitive 1SNF = -15) and no constraint (BCSF = -12)
    const fragment = makeFragment("violation-feature", [
      {
        id: "sc1",
        name: "User performs two actions",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is logged in" },
          { id: "s2", keyword: "When", text: "the user clicks action one" },
          { id: "s3", keyword: "When", text: "the user clicks action two" },
          { id: "s4", keyword: "Then", text: "both actions are processed" },
        ],
        // No constraintIds → BCSF violation
      },
    ]);
    const checkResult = checkSNF(fragment);
    const score = computeSNFScore(checkResult);
    // definitive 1SNF: -15, BCSF: -12 → 100 - 15 - 12 = 73
    expect(score.overall).toBe(73);
    expect(score.grade).toBe("good");
  });

  it("score never goes below 0", () => {
    // Pile up many violations: 2x definitive 1SNF + BCSF across multiple scenarios
    const fragment = makeFragment("many-violations", [
      {
        id: "sc1",
        name: "Scenario one",
        steps: [
          { id: "s1", keyword: "Given", text: "the user must have verified email" },
          { id: "s2", keyword: "When", text: "action one" },
          { id: "s3", keyword: "When", text: "action two" },
          { id: "s4", keyword: "When", text: "action three" },
          { id: "s5", keyword: "Then", text: "result" },
        ],
      },
      {
        id: "sc2",
        name: "Scenario two",
        steps: [
          { id: "s6", keyword: "Given", text: "the system must be in ready state" },
          { id: "s7", keyword: "When", text: "event one" },
          { id: "s8", keyword: "When", text: "event two" },
          { id: "s9", keyword: "Then", text: "outcome" },
        ],
      },
    ]);
    const checkResult = checkSNF(fragment);
    const score = computeSNFScore(checkResult);
    expect(score.overall).toBeGreaterThanOrEqual(0);
  });
});

// ---------------------------------------------------------------------------
// Suggestions tests
// ---------------------------------------------------------------------------

describe("getSuggestion", () => {
  it("returns a non-empty title for 1SNF", () => {
    const suggestion = getSuggestion("1SNF");
    expect(suggestion.title.length).toBeGreaterThan(0);
  });

  it("returns an example.before for BCSF", () => {
    const suggestion = getSuggestion("BCSF");
    expect(suggestion.example).toBeDefined();
    expect(suggestion.example!.before.length).toBeGreaterThan(0);
  });

  it("returns suggestion for 2SNF with guidance", () => {
    const suggestion = getSuggestion("2SNF");
    expect(suggestion.guidance.length).toBeGreaterThan(0);
  });

  it("returns suggestion for 3SNF with example", () => {
    const suggestion = getSuggestion("3SNF");
    expect(suggestion.example).toBeDefined();
    expect(suggestion.example!.after.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// validateSNF tests
// ---------------------------------------------------------------------------

describe("validateSNF", () => {
  it("returns ValidationResults with severity 'error' for definitive 1SNF", () => {
    const fragment = makeFragment("error-snf", [
      {
        id: "sc1",
        name: "Multi-action scenario",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is logged in" },
          { id: "s2", keyword: "When", text: "user does action one" },
          { id: "s3", keyword: "When", text: "user does action two" },
          { id: "s4", keyword: "Then", text: "result" },
        ],
        // No constraint → also BCSF
      },
    ]);
    const results = validateSNF(fragment);
    const errors = results.filter((r) => r.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
  });

  it("returns ValidationResults with severity 'error' for BCSF", () => {
    const fragment = makeFragment("bcsf-error", [
      {
        id: "sc1",
        name: "Untraced then scenario",
        steps: [
          { id: "s1", keyword: "Given", text: "the state is set" },
          { id: "s2", keyword: "When", text: "the action occurs" },
          { id: "s3", keyword: "Then", text: "the assertion holds" },
        ],
        // No constraintIds
      },
    ]);
    const results = validateSNF(fragment);
    const bcsfErrors = results.filter((r) => r.source === "SNF/BCSF" && r.severity === "error");
    expect(bcsfErrors.length).toBeGreaterThan(0);
  });

  it("returns ValidationResults with severity 'warning' for 3SNF", () => {
    const fragment = makeFragment("warning-snf", [
      {
        id: "sc1",
        name: "Modal in given",
        steps: [
          { id: "s1", keyword: "Given", text: "the user must be verified" },
          { id: "s2", keyword: "When", text: "the user submits" },
          { id: "s3", keyword: "Then", text: "it is processed" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const results = validateSNF(fragment);
    const snf3Warnings = results.filter((r) => r.source === "SNF/3SNF");
    expect(snf3Warnings.length).toBeGreaterThan(0);
    expect(snf3Warnings[0]!.severity).toBe("warning");
  });
});

// ---------------------------------------------------------------------------
// Violation suggestion field tests
// ---------------------------------------------------------------------------

describe("SNF violation suggestion fields", () => {
  it("every 1SNF violation has a non-empty suggestion", () => {
    const fragment = makeFragment("snf1-suggestions", [
      {
        id: "sc1",
        name: "User clicks and submits",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is ready" },
          { id: "s2", keyword: "When", text: "the user clicks" },
          { id: "s3", keyword: "When", text: "the user submits" },
          { id: "s4", keyword: "Then", text: "it works" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const snf1 = result.violations.filter((v) => v.type === "1SNF");
    expect(snf1.length).toBeGreaterThan(0);
    for (const v of snf1) {
      expect(v.suggestion.length).toBeGreaterThan(0);
    }
  });

  it("3SNF violation suggestion mentions \'Then step\'", () => {
    const fragment = makeFragment("snf3-suggestions", [
      {
        id: "sc1",
        name: "Modal in given",
        steps: [
          { id: "s1", keyword: "Given", text: "the user must be verified" },
          { id: "s2", keyword: "When", text: "the user submits" },
          { id: "s3", keyword: "Then", text: "it is processed" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const snf3 = result.violations.filter((v) => v.type === "3SNF");
    expect(snf3.length).toBeGreaterThan(0);
    expect(snf3[0]!.suggestion).toMatch(/Then step/i);
  });

  it("BCSF violation suggestion mentions \'Given step\'", () => {
    const fragment = makeFragment("bcsf-suggestions", [
      {
        id: "sc1",
        name: "Untraced scenario",
        steps: [
          { id: "s1", keyword: "Given", text: "the state is set" },
          { id: "s2", keyword: "When", text: "action occurs" },
          { id: "s3", keyword: "Then", text: "outcome is observed" },
        ],
      },
    ]);
    const result = checkSNF(fragment);
    const bcsf = result.violations.filter((v) => v.type === "BCSF");
    expect(bcsf.length).toBeGreaterThan(0);
    expect(bcsf[0]!.suggestion).toMatch(/Given step/i);
  });

  it("2SNF violation suggestion mentions \'split\'", () => {
    const fragment = makeFragment("snf2-suggestions", [
      {
        id: "sc1",
        name: "Mixed domain scenario",
        steps: [
          { id: "s1", keyword: "Given", text: "the user is logged in with a valid token" },
          { id: "s2", keyword: "When", text: "the user makes a payment with their credit card" },
          { id: "s3", keyword: "Then", text: "the transaction is complete" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const result = checkSNF(fragment);
    const snf2 = result.violations.filter((v) => v.type === "2SNF");
    expect(snf2.length).toBeGreaterThan(0);
    expect(snf2[0]!.suggestion).toMatch(/split/i);
  });
});

// ---------------------------------------------------------------------------
// Grade threshold tests
// ---------------------------------------------------------------------------

describe("SNF grade thresholds", () => {
  it("score 100 \u2192 grade good", () => {
    const fragment = makeFragment("grade-good-100", [
      {
        id: "sc1",
        name: "Clean scenario",
        steps: [
          { id: "s1", keyword: "Given", text: "state is ready" },
          { id: "s2", keyword: "When", text: "action is taken" },
          { id: "s3", keyword: "Then", text: "result is observed" },
        ],
        constraintIds: ["c1"],
      },
    ]);
    const score = computeSNFScore(checkSNF(fragment));
    expect(score.grade).toBe("good");
  });

  it("score 70 \u2192 grade good (boundary)", () => {
    const fragment = makeFragment("grade-boundary-70", [
      {
        id: "sc1",
        name: "First multi-when scenario",
        steps: [
          { id: "s1", keyword: "Given", text: "state one" },
          { id: "s2", keyword: "When", text: "action one" },
          { id: "s3", keyword: "When", text: "action two" },
          { id: "s4", keyword: "Then", text: "result one" },
        ],
        constraintIds: ["c1"],
      },
      {
        id: "sc2",
        name: "Second multi-when scenario",
        steps: [
          { id: "s5", keyword: "Given", text: "state two" },
          { id: "s6", keyword: "When", text: "action three" },
          { id: "s7", keyword: "When", text: "action four" },
          { id: "s8", keyword: "Then", text: "result two" },
        ],
        constraintIds: ["c2"],
      },
    ]);
    const score = computeSNFScore(checkSNF(fragment));
    expect(score.overall).toBe(70);
    expect(score.grade).toBe("good");
  });

  it("score 40 \u2192 grade acceptable (boundary)", () => {
    const fragment = makeFragment("grade-boundary-40", [
      {
        id: "sc1",
        name: "s1 multi-when",
        steps: [
          { id: "a1", keyword: "Given", text: "state" },
          { id: "a2", keyword: "When", text: "when one" },
          { id: "a3", keyword: "When", text: "when two" },
          { id: "a4", keyword: "Then", text: "then one" },
        ],
        constraintIds: ["c1"],
      },
      {
        id: "sc2",
        name: "s2 multi-when",
        steps: [
          { id: "b1", keyword: "Given", text: "state" },
          { id: "b2", keyword: "When", text: "when three" },
          { id: "b3", keyword: "When", text: "when four" },
          { id: "b4", keyword: "Then", text: "then two" },
        ],
        constraintIds: ["c2"],
      },
      {
        id: "sc3",
        name: "s3 multi-when",
        steps: [
          { id: "c1", keyword: "Given", text: "state" },
          { id: "c2", keyword: "When", text: "when five" },
          { id: "c3", keyword: "When", text: "when six" },
          { id: "c4", keyword: "Then", text: "then three" },
        ],
        constraintIds: ["c3"],
      },
      {
        id: "sc4",
        name: "s4 multi-when",
        steps: [
          { id: "d1", keyword: "Given", text: "state" },
          { id: "d2", keyword: "When", text: "when seven" },
          { id: "d3", keyword: "When", text: "when eight" },
          { id: "d4", keyword: "Then", text: "then four" },
        ],
        constraintIds: ["c4"],
      },
    ]);
    const score = computeSNFScore(checkSNF(fragment));
    expect(score.overall).toBe(40);
    expect(score.grade).toBe("acceptable");
  });

  it("score below 40 \u2192 grade poor", () => {
    const fragment = makeFragment("grade-poor", [
      {
        id: "sc1",
        name: "m1",
        steps: [
          { id: "p1", keyword: "Given", text: "state" },
          { id: "p2", keyword: "When", text: "w1" },
          { id: "p3", keyword: "When", text: "w2" },
          { id: "p4", keyword: "Then", text: "t1" },
        ],
      },
      {
        id: "sc2",
        name: "m2",
        steps: [
          { id: "q1", keyword: "Given", text: "state" },
          { id: "q2", keyword: "When", text: "w3" },
          { id: "q3", keyword: "When", text: "w4" },
          { id: "q4", keyword: "Then", text: "t2" },
        ],
      },
      {
        id: "sc3",
        name: "m3",
        steps: [
          { id: "r1", keyword: "Given", text: "state" },
          { id: "r2", keyword: "When", text: "w5" },
          { id: "r3", keyword: "When", text: "w6" },
          { id: "r4", keyword: "Then", text: "t3" },
        ],
      },
    ]);
    const score = computeSNFScore(checkSNF(fragment));
    expect(score.overall).toBeLessThan(40);
    expect(score.grade).toBe("poor");
  });
});

// ---------------------------------------------------------------------------
// formatViolationLine tests
// ---------------------------------------------------------------------------

describe("formatViolationLine", () => {
  it("includes \u2192 suggestion arrow for a violation", () => {
    const line = formatViolationLine({
      message: "Scenario X has two When steps",
      suggestion: "Split into two atomic scenarios",
      definitive: true,
    });
    expect(line).toContain("\u2192");
    expect(line).toContain("Split into two atomic scenarios");
  });

  it("uses \u2717 icon for definitive violations", () => {
    const line = formatViolationLine({
      message: "error message",
      suggestion: "fix it",
      definitive: true,
    });
    expect(line).toContain("\u2717");
  });

  it("uses \u26a0 icon for best-effort violations", () => {
    const line = formatViolationLine({
      message: "warning message",
      suggestion: "consider this",
      definitive: false,
    });
    expect(line).toContain("\u26a0");
    expect(line).toContain("(best-effort)");
  });
});
