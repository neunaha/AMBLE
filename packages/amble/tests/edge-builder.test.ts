import { describe, it, expect, beforeEach } from "vitest";
import { buildIntraFeatureEdges } from "../src/parser/edge-builder.js";
import { extractConstraints } from "../src/parser/constraint-extractor.js";
import { extractInterfaces } from "../src/parser/interface-extractor.js";
import type { FeatureNode, ScenarioNode, StepNode, EntityNode, ConstraintNode } from "../src/core/interfaces/index.js";

const feature: FeatureNode = { id: "feat-1", type: "feature", name: "User Auth" };
const scenarios: ScenarioNode[] = [
  { id: "scen-1", type: "scenario", name: "Valid login", featureId: "feat-1" },
  { id: "scen-2", type: "scenario", name: "Failed login", featureId: "feat-1" },
];
const steps: StepNode[] = [
  { id: "step-1", type: "step", keyword: "Given", text: "a registered user with email", scenarioId: "scen-1" },
  { id: "step-2", type: "step", keyword: "When", text: "the user submits credentials", scenarioId: "scen-1" },
  { id: "step-3", type: "step", keyword: "Then", text: "a session token is returned", scenarioId: "scen-1" },
  { id: "step-4", type: "step", keyword: "Given", text: "a registered user with email", scenarioId: "scen-2" },
  { id: "step-5", type: "step", keyword: "When", text: "the user submits wrong password", scenarioId: "scen-2" },
  { id: "step-6", type: "step", keyword: "Then", text: "an error message is shown", scenarioId: "scen-2" },
];
const entities: EntityNode[] = [
  { id: "ent-1", type: "entity", name: "user", references: ["scen-1", "scen-2"] },
  { id: "ent-2", type: "entity", name: "session token", references: ["scen-1"] },
];

describe("intra-feature edge builder", () => {
  it("creates Feature→Scenario CONTAINS edges", () => {
    const edges = buildIntraFeatureEdges(feature, scenarios, steps, entities);
    const containsEdges = edges.filter((e) => e.type === "CONTAINS" && e.source === feature.id);
    expect(containsEdges).toHaveLength(2);
    expect(containsEdges.map((e) => e.target)).toContain("scen-1");
    expect(containsEdges.map((e) => e.target)).toContain("scen-2");
  });

  it("creates Scenario→Step CONTAINS edges", () => {
    const edges = buildIntraFeatureEdges(feature, scenarios, steps, entities);
    const scen1Steps = edges.filter((e) => e.type === "CONTAINS" && e.source === "scen-1" && steps.some((s) => s.id === e.target));
    expect(scen1Steps).toHaveLength(3);
  });

  it("creates Entity→Scenario SHARES_STATE_WITH edges for shared entities", () => {
    const edges = buildIntraFeatureEdges(feature, scenarios, steps, entities);
    // "user" is referenced in both scen-1 and scen-2
    const sharesEdges = edges.filter((e) => e.type === "SHARES_STATE_WITH");
    expect(sharesEdges.length).toBeGreaterThan(0);
  });

  it("does not create SHARES_STATE_WITH for entities in only one scenario", () => {
    const edges = buildIntraFeatureEdges(feature, scenarios, steps, entities);
    // "session token" is only in scen-1 — should not have SHARES_STATE_WITH
    const tokenShares = edges.filter((e) =>
      e.type === "SHARES_STATE_WITH" &&
      (e.source === "ent-2" || e.target === "ent-2"),
    );
    expect(tokenShares).toHaveLength(0);
  });

  it("returns empty edges for empty inputs", () => {
    const emptyFeature: FeatureNode = { id: "f", type: "feature", name: "Empty" };
    const edges = buildIntraFeatureEdges(emptyFeature, [], [], []);
    expect(edges).toHaveLength(0);
  });

  it("all edges have unique IDs", () => {
    const edges = buildIntraFeatureEdges(feature, scenarios, steps, entities);
    const ids = edges.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // --- REFERENCES edges ---

  it("creates Step→Entity REFERENCES edges", () => {
    const edges = buildIntraFeatureEdges(feature, scenarios, steps, entities);
    const refEdges = edges.filter((e) => e.type === "REFERENCES");
    // "user" appears in step-1 text ("registered user") and step-4 text
    expect(refEdges.length).toBeGreaterThan(0);
    expect(refEdges.some((e) => e.target === "ent-1")).toBe(true); // ent-1 = user
  });

  it("creates Step→Constraint REFERENCES edges for all Then-phase steps in covered scenarios", () => {
    // New behavior (AMBLE-065 fix): constraint.appliesTo is the source of truth.
    // All Then-phase steps in a covered scenario get REFERENCES edges to the constraint.
    // Previously, only steps with step.text === constraint.rule were wired (exact match
    // almost never fires for AI-generated specs — see ADR in edge-builder.ts for rationale).
    const constraintSteps: StepNode[] = [
      { id: "cs-1", type: "step", keyword: "Then", text: "the account must be locked after 5 attempts", scenarioId: "scen-1" },
    ];
    const constraints: ConstraintNode[] = [
      { id: "con-1", type: "constraint", name: "account lock", rule: "the account must be locked after 5 attempts", appliesTo: ["scen-1"] },
    ];
    // scen-1 has 2 Then steps: step-3 (from base steps) + cs-1 (added here)
    const edges = buildIntraFeatureEdges(feature, scenarios, [...steps, ...constraintSteps], entities, constraints);
    const conRefEdges = edges.filter((e) => e.type === "REFERENCES" && e.target === "con-1");
    // Both Then steps in scen-1 should be wired to con-1
    expect(conRefEdges).toHaveLength(2);
    expect(conRefEdges.map((e) => e.source)).toContain("cs-1");
    expect(conRefEdges.map((e) => e.source)).toContain("step-3");
    // Scen-2 should not be wired (constraint only covers scen-1)
    expect(conRefEdges.map((e) => e.source)).not.toContain("step-6");
  });
});

describe("constraint extractor", () => {
  it("extracts constraints from steps with business rule patterns", () => {
    const ruleSteps: StepNode[] = [
      { id: "s1", type: "step", keyword: "Then", text: "the account must be locked after 5 failed attempts", scenarioId: "sc1" },
      { id: "s2", type: "step", keyword: "Then", text: "the password should not exceed 128 characters", scenarioId: "sc1" },
      { id: "s3", type: "step", keyword: "Then", text: "a session token is returned", scenarioId: "sc1" },
    ];
    const constraints = extractConstraints(ruleSteps);
    expect(constraints.length).toBeGreaterThanOrEqual(2);
    expect(constraints.every((c) => c.type === "constraint")).toBe(true);
  });

  it("returns empty array for steps without constraints", () => {
    const plainSteps: StepNode[] = [
      { id: "s1", type: "step", keyword: "Given", text: "a user exists", scenarioId: "sc1" },
      { id: "s2", type: "step", keyword: "When", text: "the user clicks login", scenarioId: "sc1" },
    ];
    const constraints = extractConstraints(plainSteps);
    expect(constraints).toHaveLength(0);
  });

  it("returns empty array for empty steps", () => {
    expect(extractConstraints([])).toHaveLength(0);
  });
});

describe("interface extractor", () => {
  it("extracts interface nodes from steps mentioning API patterns", () => {
    const apiSteps: StepNode[] = [
      { id: "s1", type: "step", keyword: "When", text: "a POST request is sent to /api/auth/login", scenarioId: "sc1" },
      { id: "s2", type: "step", keyword: "When", text: "the user calls GET /api/users/profile", scenarioId: "sc1" },
      { id: "s3", type: "step", keyword: "Then", text: "the response is 200 OK", scenarioId: "sc1" },
    ];
    const interfaces = extractInterfaces(apiSteps);
    expect(interfaces.length).toBeGreaterThanOrEqual(2);
    expect(interfaces.every((i) => i.type === "interface")).toBe(true);
  });

  it("extracts HTTP method and path", () => {
    const apiSteps: StepNode[] = [
      { id: "s1", type: "step", keyword: "When", text: "a POST request to /api/payments/charge", scenarioId: "sc1" },
    ];
    const interfaces = extractInterfaces(apiSteps);
    expect(interfaces.length).toBeGreaterThanOrEqual(1);
    const iface = interfaces[0]!;
    expect(iface.method).toBe("POST");
    expect(iface.path).toContain("/api/payments");
  });

  it("returns empty for steps without API patterns", () => {
    const plainSteps: StepNode[] = [
      { id: "s1", type: "step", keyword: "Given", text: "a user exists", scenarioId: "sc1" },
    ];
    expect(extractInterfaces(plainSteps)).toHaveLength(0);
  });

  it("returns empty for empty steps", () => {
    expect(extractInterfaces([])).toHaveLength(0);
  });
});
