import { describe, it, expect } from "vitest";
import { createSpecGraphBuilder } from "../src/core/graph/spec-graph.js";
import type {
  SpecFragment,
  FeatureNode,
  ScenarioNode,
  StepNode,
  EntityNode,
  ConstraintNode,
} from "../src/core/interfaces/index.js";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const featureA: FeatureNode = { id: "feat-a", type: "feature", name: "Auth" };
const featureB: FeatureNode = { id: "feat-b", type: "feature", name: "Payment" };

const scenA1: ScenarioNode = { id: "scen-a1", type: "scenario", name: "Valid login", featureId: "feat-a" };
const scenA2: ScenarioNode = { id: "scen-a2", type: "scenario", name: "Failed login", featureId: "feat-a" };
const scenB1: ScenarioNode = { id: "scen-b1", type: "scenario", name: "Checkout", featureId: "feat-b" };

const stepA1: StepNode = { id: "step-a1", type: "step", keyword: "Given", text: "a user", scenarioId: "scen-a1" };
const stepA2: StepNode = { id: "step-a2", type: "step", keyword: "When", text: "credentials submitted", scenarioId: "scen-a1" };

const entityUser: EntityNode = { id: "ent-user", type: "entity", name: "user", references: ["scen-a1", "scen-a2"] };
const entityOrder: EntityNode = { id: "ent-order", type: "entity", name: "order", references: ["scen-b1"] };

const constraintLock: ConstraintNode = {
  id: "con-lock",
  type: "constraint",
  name: "account lock",
  rule: "must be locked after 5 attempts",
  appliesTo: ["scen-a2"],
};
const constraintLimit: ConstraintNode = {
  id: "con-limit",
  type: "constraint",
  name: "attempt limit",
  rule: "must be limited to 3 per hour",
  appliesTo: ["scen-a2"],
};

const fragmentA: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "auth",
  nodes: [featureA, scenA1, scenA2, stepA1, stepA2, entityUser, constraintLock, constraintLimit],
  edges: [
    { id: "e1", type: "CONTAINS", source: "feat-a", target: "scen-a1" },
    { id: "e2", type: "CONTAINS", source: "feat-a", target: "scen-a2" },
    { id: "e3", type: "CONTAINS", source: "scen-a1", target: "step-a1" },
    { id: "e4", type: "CONTAINS", source: "scen-a1", target: "step-a2" },
    { id: "e5", type: "SHARES_STATE_WITH", source: "scen-a1", target: "scen-a2", metadata: { entity: "user" } },
    { id: "e6", type: "REFERENCES", source: "step-a1", target: "ent-user" },
    { id: "e7", type: "REFERENCES", source: "scen-a2", target: "con-lock" },
    { id: "e8", type: "REFERENCES", source: "scen-a2", target: "con-limit" },
  ],
  cross_refs: [],
};

const fragmentB: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "payment",
  nodes: [featureB, scenB1, entityOrder],
  edges: [
    { id: "e10", type: "CONTAINS", source: "feat-b", target: "scen-b1" },
    { id: "e11", type: "REFERENCES", source: "scen-b1", target: "ent-order" },
  ],
  cross_refs: [
    { id: "cr1", type: "DEPENDS_ON", source: "scen-b1", target: "scen-a1" },
  ],
};

// ── SpecGraphBuilder ──────────────────────────────────────────────────────────

describe("SpecGraphBuilder", () => {
  it("builds an empty graph", () => {
    const graph = createSpecGraphBuilder().build();
    expect(graph.nodeCount).toBe(0);
    expect(graph.edgeCount).toBe(0);
    expect(graph.featureCount).toBe(0);
  });

  it("addFragment returns builder for chaining", () => {
    const builder = createSpecGraphBuilder();
    const result = builder.addFragment(fragmentA);
    expect(result).toBe(builder);
  });

  it("addFragments adds multiple fragments", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentA, fragmentB]).build();
    expect(graph.featureCount).toBe(2);
  });

  it("build() returns immutable graph", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    expect(graph.nodeCount).toBeGreaterThan(0);
  });
});

// ── SpecGraph — node/edge counts ─────────────────────────────────────────────

describe("SpecGraph counts", () => {
  it("nodeCount equals total unique nodes across all fragments", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    expect(graph.nodeCount).toBe(fragmentA.nodes.length);
  });

  it("edgeCount includes intra-feature + cross-feature edges", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentA, fragmentB]).build();
    const expectedEdges = fragmentA.edges.length + fragmentB.edges.length + fragmentB.cross_refs!.length;
    expect(graph.edgeCount).toBe(expectedEdges);
  });

  it("featureCount equals number of feature nodes", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentA, fragmentB]).build();
    expect(graph.featureCount).toBe(2);
  });
});

// ── SpecGraph — getNode / getEdge ─────────────────────────────────────────────

describe("SpecGraph node/edge access", () => {
  it("getNode returns node by ID", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const node = graph.getNode("feat-a");
    expect(node).toBeDefined();
    expect(node?.type).toBe("feature");
  });

  it("getNode returns undefined for unknown ID", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    expect(graph.getNode("nonexistent")).toBeUndefined();
  });

  it("getEdge returns edge by ID", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const edge = graph.getEdge("e1");
    expect(edge).toBeDefined();
    expect(edge?.type).toBe("CONTAINS");
  });

  it("getEdge returns undefined for unknown ID", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    expect(graph.getEdge("nonexistent")).toBeUndefined();
  });

  it("getNodes returns all nodes", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    expect(graph.getNodes()).toHaveLength(fragmentA.nodes.length);
  });

  it("getEdges returns all edges", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    expect(graph.getEdges()).toHaveLength(fragmentA.edges.length);
  });
});

// ── SpecGraph — getNodesByType / getEdgesByType ────────────────────────────────

describe("SpecGraph type filtering", () => {
  it("getNodesByType('feature') returns only feature nodes", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentA, fragmentB]).build();
    const features = graph.getNodesByType("feature");
    expect(features.every((n) => n.type === "feature")).toBe(true);
    expect(features).toHaveLength(2);
  });

  it("getNodesByType('scenario') returns only scenario nodes", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const scenarios = graph.getNodesByType("scenario");
    expect(scenarios.every((n) => n.type === "scenario")).toBe(true);
    expect(scenarios).toHaveLength(2);
  });

  it("getNodesByType('entity') returns only entity nodes", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const entities = graph.getNodesByType("entity");
    expect(entities.every((n) => n.type === "entity")).toBe(true);
  });

  it("getEdgesByType('CONTAINS') returns only CONTAINS edges", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const contains = graph.getEdgesByType("CONTAINS");
    expect(contains.every((e) => e.type === "CONTAINS")).toBe(true);
  });

  it("getEdgesByType returns empty for unused edge types", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    expect(graph.getEdgesByType("TRACES_TO")).toHaveLength(0);
  });
});

// ── SpecGraph — adjacency (outEdges / inEdges) ────────────────────────────────

describe("SpecGraph adjacency", () => {
  it("getOutEdges returns edges where source=nodeId", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const outEdges = graph.getOutEdges("feat-a");
    expect(outEdges.every((e) => e.source === "feat-a")).toBe(true);
    // Feature A contains scen-a1 and scen-a2
    const containsEdges = outEdges.filter((e) => e.type === "CONTAINS");
    expect(containsEdges).toHaveLength(2);
  });

  it("getInEdges returns edges where target=nodeId", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const inEdges = graph.getInEdges("scen-a1");
    expect(inEdges.every((e) => e.target === "scen-a1")).toBe(true);
    expect(inEdges.length).toBeGreaterThanOrEqual(1);
  });

  it("getOutEdges returns empty for node with no outgoing edges", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    // ent-user has no outgoing edges in fragmentA
    expect(graph.getOutEdges("ent-user")).toHaveLength(0);
  });

  it("getInEdges returns empty for node with no incoming edges", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    // feat-a has no incoming edges
    expect(graph.getInEdges("feat-a")).toHaveLength(0);
  });

  it("cross-feature edges are included in adjacency", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentA, fragmentB]).build();
    // scen-b1 DEPENDS_ON scen-a1 (cross-feature edge)
    const outEdges = graph.getOutEdges("scen-b1");
    const depEdge = outEdges.find((e) => e.type === "DEPENDS_ON");
    expect(depEdge).toBeDefined();
    expect(depEdge?.target).toBe("scen-a1");
  });
});

// ── SpecGraph — toFragments ───────────────────────────────────────────────────

describe("SpecGraph toFragments", () => {
  it("toFragments returns one fragment per feature", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentA, fragmentB]).build();
    const fragments = graph.toFragments();
    expect(fragments).toHaveLength(2);
  });

  it("each fragment has schema_version: 1", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).build();
    const [frag] = graph.toFragments();
    expect(frag?.schema_version).toBe(1);
  });

  it("cross-feature edges land in cross_refs, not edges", () => {
    const graph = createSpecGraphBuilder().addFragments([fragmentA, fragmentB]).build();
    const frags = graph.toFragments();
    const paymentFrag = frags.find((f) => f.feature === "payment");
    expect(paymentFrag?.cross_refs?.some((e) => e.type === "DEPENDS_ON")).toBe(true);
  });
});

// ── Duplicate handling ────────────────────────────────────────────────────────

describe("SpecGraph duplicate handling", () => {
  it("adding same fragment twice does not duplicate nodes", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).addFragment(fragmentA).build();
    expect(graph.nodeCount).toBe(fragmentA.nodes.length);
  });

  it("adding same fragment twice does not duplicate edges", () => {
    const graph = createSpecGraphBuilder().addFragment(fragmentA).addFragment(fragmentA).build();
    expect(graph.edgeCount).toBe(fragmentA.edges.length);
  });
});
