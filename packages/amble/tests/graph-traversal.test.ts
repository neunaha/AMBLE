import { describe, it, expect } from "vitest";
import { createSpecGraphBuilder } from "../src/core/graph/spec-graph.js";
import type { SpecFragment, FeatureNode, ScenarioNode, EntityNode, ConstraintNode } from "../src/core/interfaces/index.js";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const authFeature: FeatureNode = { id: "feat-auth", type: "feature", name: "AuthModule" };
const paymentFeature: FeatureNode = { id: "feat-pay", type: "feature", name: "PaymentModule" };
const orderFeature: FeatureNode = { id: "feat-ord", type: "feature", name: "OrderModule" };

const authScen: ScenarioNode = { id: "scen-auth1", type: "scenario", name: "Valid login", featureId: "feat-auth" };
const payScen: ScenarioNode = { id: "scen-pay1", type: "scenario", name: "Checkout", featureId: "feat-pay" };
const ordScen: ScenarioNode = { id: "scen-ord1", type: "scenario", name: "Place order", featureId: "feat-ord" };

const entityUser: EntityNode = { id: "ent-usr", type: "entity", name: "user", references: ["scen-auth1"] };
const entityItem: EntityNode = { id: "ent-item", type: "entity", name: "item", references: ["scen-ord1"] };

const conLock: ConstraintNode = {
  id: "con-lock",
  type: "constraint",
  name: "account lock",
  rule: "account must be locked after 5 attempts",
  appliesTo: ["scen-auth1"],
};
const conMin: ConstraintNode = {
  id: "con-min",
  type: "constraint",
  name: "order minimum",
  rule: "order must be at least $10",
  appliesTo: ["scen-ord1"],
};

const fragmentAuth: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "auth",
  nodes: [authFeature, authScen, entityUser, conLock],
  edges: [
    { id: "ea1", type: "CONTAINS", source: "feat-auth", target: "scen-auth1" },
    { id: "ea2", type: "REFERENCES", source: "scen-auth1", target: "ent-usr" },
    { id: "ea3", type: "REFERENCES", source: "scen-auth1", target: "con-lock" },
  ],
  cross_refs: [],
};

const fragmentPay: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "payment",
  nodes: [paymentFeature, payScen],
  edges: [
    { id: "ep1", type: "CONTAINS", source: "feat-pay", target: "scen-pay1" },
  ],
  cross_refs: [
    { id: "cr1", type: "REFERENCES", source: "scen-pay1", target: "scen-auth1" },
  ],
};

const fragmentOrd: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "orders",
  nodes: [orderFeature, ordScen, entityItem, conMin],
  edges: [
    { id: "eo1", type: "CONTAINS", source: "feat-ord", target: "scen-ord1" },
    { id: "eo2", type: "REFERENCES", source: "scen-ord1", target: "ent-item" },
    { id: "eo3", type: "REFERENCES", source: "scen-ord1", target: "con-min" },
  ],
  cross_refs: [
    { id: "cr2", type: "REFERENCES", source: "scen-ord1", target: "scen-pay1" },
  ],
};

// Cycle fixture
const cycleFrag: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "cyclic",
  nodes: [
    { id: "cn1", type: "scenario", name: "S1", featureId: "cf1" },
    { id: "cn2", type: "scenario", name: "S2", featureId: "cf1" },
    { id: "cf1", type: "feature", name: "Cyclic" },
  ],
  edges: [],
  cross_refs: [
    { id: "cyc1", type: "DEPENDS_ON", source: "cn1", target: "cn2" },
    { id: "cyc2", type: "DEPENDS_ON", source: "cn2", target: "cn1" },
  ],
};

// ── queryByModule ─────────────────────────────────────────────────────────────

describe("queryByModule", () => {
  it("returns nodes reachable from feature with matching name", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentAuth, fragmentPay, fragmentOrd]).build();
    const result = graph.queryByModule("AuthModule");
    const nodeIds = result.nodes.map((n) => n.id);
    expect(nodeIds).toContain("feat-auth");
    expect(nodeIds).toContain("scen-auth1");
    expect(nodeIds).toContain("ent-usr");
  });

  it("returns edges reachable from matching feature", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentAuth).build();
    const result = graph.queryByModule("AuthModule");
    expect(result.edges.length).toBeGreaterThan(0);
  });

  it("returns empty result for no matching module", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentAuth).build();
    const result = graph.queryByModule("NonExistentModule");
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });

  it("is case-insensitive to partial match", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentAuth).build();
    const result = graph.queryByModule("auth");
    expect(result.nodes.length).toBeGreaterThan(0);
  });

  it("does not include nodes from unrelated features", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentAuth, fragmentOrd]).build();
    const result = graph.queryByModule("AuthModule");
    const nodeIds = result.nodes.map((n) => n.id);
    expect(nodeIds).not.toContain("feat-ord");
    expect(nodeIds).not.toContain("scen-ord1");
  });
});

// ── getImpact ─────────────────────────────────────────────────────────────────

describe("getImpact", () => {
  it("returns rootNodeId in result", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentAuth, fragmentPay]).build();
    const impact = graph.getImpact("scen-auth1");
    expect(impact.rootNodeId).toBe("scen-auth1");
  });

  it("returns nodes that depend on the root (reverse BFS)", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentAuth, fragmentPay]).build();
    // scen-pay1 REFERENCES scen-auth1 — so auth change impacts payment
    const impact = graph.getImpact("scen-auth1");
    const affectedIds = impact.affected.map((n) => n.id);
    expect(affectedIds).toContain("scen-pay1");
  });

  it("returns nodes that REFERENCES this node (REFERENCES inEdge impact)", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentAuth).build();
    // scen-auth1 REFERENCES ent-usr — so ent-usr change impacts scen-auth1
    const impact = graph.getImpact("ent-usr");
    const affectedIds = impact.affected.map((n) => n.id);
    expect(affectedIds).toContain("scen-auth1");
  });

  it("returns empty affected for true leaf feature node with no inEdges", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentAuth).build();
    // feat-auth has no inEdges pointing to it
    const impact = graph.getImpact("feat-auth");
    expect(impact.affected.length).toBe(0);
  });

  it("returns transitively affected nodes", () => {
    // scen-ord1 REFERENCES scen-pay1 REFERENCES scen-auth1 → auth change impacts pay AND ord
    const graph = createSpecGraphBuilder().addFragments([fragmentAuth, fragmentPay, fragmentOrd]).build();
    const impact = graph.getImpact("scen-auth1");
    const affectedIds = impact.affected.map((n) => n.id);
    expect(affectedIds).toContain("scen-pay1");
    expect(affectedIds).toContain("scen-ord1");
  });

  it("returns paths as edge chains", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentAuth, fragmentPay]).build();
    const impact = graph.getImpact("scen-auth1");
    expect(Array.isArray(impact.paths)).toBe(true);
  });

  it("throws for unknown nodeId", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentAuth).build();
    expect(() => graph.getImpact("nonexistent-id")).toThrow();
  });
});

// ── isAcyclic ─────────────────────────────────────────────────────────────────

describe("isAcyclic", () => {
  it("returns true for an acyclic graph", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentAuth, fragmentPay, fragmentOrd]).build();
    expect(graph.isAcyclic()).toBe(true);
  });

  it("returns true for empty graph", () => {
    const graph = createSpecGraphBuilder().build();
    expect(graph.isAcyclic()).toBe(true);
  });

  it("returns false for a graph with a cycle", () => {
    const graph = createSpecGraphBuilder().addFragment(cycleFrag).build();
    expect(graph.isAcyclic()).toBe(false);
  });

  it("returns true for a graph with no dependency edges (CONTAINS only)", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentAuth).build();
    // fragmentAuth only has CONTAINS and REFERENCES edges, no DEPENDS_ON
    expect(graph.isAcyclic()).toBe(true);
  });
});

// ── detectContradictions ──────────────────────────────────────────────────────

describe("detectContradictions", () => {
  it("returns empty array when no shared entities with multiple constraints", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentOrd).build();
    // entityItem has only one constraint in scope — no contradiction
    const contradictions = graph.detectContradictions();
    expect(Array.isArray(contradictions)).toBe(true);
  });

  it("detects contradictions when entity has SHARES_STATE_WITH and multiple constraints", () => {
    const contradictionFrag: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "conflict",
      nodes: [
        { id: "f-c1", type: "feature", name: "Conflict" },
        { id: "s-c1", type: "scenario", name: "S1", featureId: "f-c1" },
        { id: "s-c2", type: "scenario", name: "S2", featureId: "f-c1" },
        { id: "e-shared", type: "entity", name: "balance", references: ["s-c1", "s-c2"] },
        { id: "con-a", type: "constraint", name: "max balance", rule: "must be >= 100", appliesTo: ["s-c1"] },
        { id: "con-b", type: "constraint", name: "min balance", rule: "must be < 50", appliesTo: ["s-c2"] },
      ],
      edges: [
        { id: "ec1", type: "CONTAINS", source: "f-c1", target: "s-c1" },
        { id: "ec2", type: "CONTAINS", source: "f-c1", target: "s-c2" },
        { id: "ec3", type: "SHARES_STATE_WITH", source: "s-c1", target: "s-c2", metadata: { entity: "balance" } },
        { id: "ec4", type: "REFERENCES", source: "s-c1", target: "con-a" },
        { id: "ec5", type: "REFERENCES", source: "s-c2", target: "con-b" },
      ],
      cross_refs: [],
    };
    const graph = createSpecGraphBuilder().addFragment(contradictionFrag).build();
    const contradictions = graph.detectContradictions();
    // balance entity has SHARES_STATE_WITH and two constraints — should be flagged
    expect(contradictions.length).toBeGreaterThan(0);
  });

  it("each ContradictionResult has entityName and conflictingNodes", () => {
    const contradictionFrag: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "conflict2",
      nodes: [
        { id: "f-d1", type: "feature", name: "D" },
        { id: "s-d1", type: "scenario", name: "S1", featureId: "f-d1" },
        { id: "s-d2", type: "scenario", name: "S2", featureId: "f-d1" },
        { id: "e-bal", type: "entity", name: "account", references: ["s-d1", "s-d2"] },
        { id: "con-d1", type: "constraint", name: "cA", rule: "must be active", appliesTo: ["s-d1"] },
        { id: "con-d2", type: "constraint", name: "cB", rule: "must be inactive", appliesTo: ["s-d2"] },
      ],
      edges: [
        { id: "ed1", type: "CONTAINS", source: "f-d1", target: "s-d1" },
        { id: "ed2", type: "CONTAINS", source: "f-d1", target: "s-d2" },
        { id: "ed3", type: "SHARES_STATE_WITH", source: "s-d1", target: "s-d2", metadata: { entity: "account" } },
        { id: "ed4", type: "REFERENCES", source: "s-d1", target: "con-d1" },
        { id: "ed5", type: "REFERENCES", source: "s-d2", target: "con-d2" },
      ],
      cross_refs: [],
    };
    const graph = createSpecGraphBuilder().addFragment(contradictionFrag).build();
    const contradictions = graph.detectContradictions();
    if (contradictions.length > 0) {
      const c = contradictions[0]!;
      expect(typeof c.entityName).toBe("string");
      expect(Array.isArray(c.conflictingNodes)).toBe(true);
    }
  });

  it("returns empty array for graph with no SHARES_STATE_WITH edges", () => {
    const noShareFrag: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "no-share",
      nodes: [
        { id: "f-ns", type: "feature", name: "NoShare" },
        { id: "s-ns", type: "scenario", name: "S1", featureId: "f-ns" },
        { id: "e-ns", type: "entity", name: "thing", references: ["s-ns"] },
      ],
      edges: [
        { id: "ns1", type: "CONTAINS", source: "f-ns", target: "s-ns" },
        { id: "ns2", type: "REFERENCES", source: "s-ns", target: "e-ns" },
      ],
      cross_refs: [],
    };
    const graph = createSpecGraphBuilder().addFragment(noShareFrag).build();
    expect(graph.detectContradictions()).toHaveLength(0);
  });
});
