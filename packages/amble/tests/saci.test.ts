/**
 * SACI engine tests — AtomicWriter, ConsistencyChecker, ChangeSet.
 * Uses mock SpecGraph implementations (no import from core/graph/).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as nodeFs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { createChangeSet } from "../src/core/saci/change-set.js";
import type { ChangeSet } from "../src/core/saci/change-set.js";
import {
  createConsistencyChecker,
} from "../src/core/saci/consistency-checker.js";
import type {
  ConsistencyChecker,
  ConsistencyRule,
} from "../src/core/saci/consistency-checker.js";
import { createAtomicWriter } from "../src/core/saci/atomic-writer.js";
import { createSpecGraphBuilder } from "../src/core/graph/spec-graph.js";
import type {
  AtomicWriteResult,
} from "../src/core/saci/atomic-writer.js";
import type {
  SpecFragment,
  SpecNode,
  GraphEdge,
  ScenarioNode,
  ConstraintNode,
  EntityNode,
} from "../src/core/interfaces/index.js";
import type {
  SpecGraph,
  ContradictionResult,
  GraphQueryResult,
  ImpactResult,
} from "../src/core/interfaces/index.js";
import type { ValidationResult } from "../src/core/interfaces/index.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function makeFragment(
  featureName: string,
  overrides?: Partial<SpecFragment>,
): SpecFragment {
  return {
    schema_version: 1,
    amble_version: "0.1.0",
    feature: featureName,
    nodes: [],
    edges: [],
    ...overrides,
  };
}

function makeScenarioNode(id: string, name: string, featureId: string): ScenarioNode {
  return { id, type: "scenario", name, featureId };
}

function makeConstraintNode(id: string, name: string, rule: string): ConstraintNode {
  return { id, type: "constraint", name, rule, appliesTo: [] };
}

function makeEntityNode(id: string, name: string): EntityNode {
  return { id, type: "entity", name, references: [] };
}

function makeEdge(
  id: string,
  type: GraphEdge["type"],
  source: string,
  target: string,
): GraphEdge {
  return { id, type, source, target };
}

/**
 * Mock SpecGraph factory — provides a full SpecGraph implementation for tests.
 * All methods return safe empty defaults; callers override what the test needs.
 */
function makeMockGraph(overrides: Partial<SpecGraph> = {}): SpecGraph {
  return {
    nodeCount: 0,
    edgeCount: 0,
    featureCount: 0,
    getNode: (_id: string): SpecNode | undefined => undefined,
    getEdge: (_id: string): GraphEdge | undefined => undefined,
    getNodes: (): readonly SpecNode[] => [],
    getEdges: (): readonly GraphEdge[] => [],
    getNodesByType: (_type: SpecNode["type"]): readonly SpecNode[] => [],
    getEdgesByType: (_type: GraphEdge["type"]): readonly GraphEdge[] => [],
    getOutEdges: (_nodeId: string): readonly GraphEdge[] => [],
    getInEdges: (_nodeId: string): readonly GraphEdge[] => [],
    queryByModule: (_moduleName: string): GraphQueryResult => ({ nodes: [], edges: [] }),
    getImpact: (nodeId: string): ImpactResult => ({
      rootNodeId: nodeId,
      affected: [],
      paths: [],
    }),
    detectContradictions: (): readonly ContradictionResult[] => [],
    isAcyclic: (): boolean => true,
    toFragments: (): readonly SpecFragment[] => [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. ChangeSet tests (AMBLE-050)
// ---------------------------------------------------------------------------

describe("createChangeSet", () => {
  it("creates an empty changeset from empty array", () => {
    const cs = createChangeSet([]);
    expect(cs.size).toBe(0);
  });

  it("creates changeset with one entry", () => {
    const frag = makeFragment("auth-login");
    const cs = createChangeSet([{ featureName: "auth-login", fragment: frag }]);
    expect(cs.size).toBe(1);
    expect(cs.get("auth-login")).toBe(frag);
  });

  it("creates changeset with multiple entries", () => {
    const fragA = makeFragment("auth-login");
    const fragB = makeFragment("payment-checkout");
    const fragC = makeFragment("user-profile");
    const cs = createChangeSet([
      { featureName: "auth-login", fragment: fragA },
      { featureName: "payment-checkout", fragment: fragB },
      { featureName: "user-profile", fragment: fragC },
    ]);
    expect(cs.size).toBe(3);
    expect(cs.get("auth-login")).toBe(fragA);
    expect(cs.get("payment-checkout")).toBe(fragB);
    expect(cs.get("user-profile")).toBe(fragC);
  });

  it("last entry wins for duplicate feature names", () => {
    const fragA = makeFragment("auth-login");
    const fragB = makeFragment("auth-login");
    const cs = createChangeSet([
      { featureName: "auth-login", fragment: fragA },
      { featureName: "auth-login", fragment: fragB },
    ]);
    expect(cs.size).toBe(1);
    expect(cs.get("auth-login")).toBe(fragB);
  });

  it("returned changeset is a ReadonlyMap (has(), get(), values())", () => {
    const frag = makeFragment("auth");
    const cs = createChangeSet([{ featureName: "auth", fragment: frag }]);
    expect(cs.has("auth")).toBe(true);
    expect(cs.has("nonexistent")).toBe(false);
    const values = [...cs.values()];
    expect(values).toHaveLength(1);
    expect(values[0]).toBe(frag);
  });

  it("entries() iterates key-value pairs", () => {
    const frag = makeFragment("feature-x");
    const cs = createChangeSet([{ featureName: "feature-x", fragment: frag }]);
    const entries = [...cs.entries()];
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual(["feature-x", frag]);
  });

  it("changeset is not mutable — cannot set() on the returned map", () => {
    const cs = createChangeSet([]) as unknown as Map<string, SpecFragment>;
    expect(typeof cs.set).toBe("undefined");
  });
});

// ---------------------------------------------------------------------------
// 2. ConsistencyChecker tests (AMBLE-051, AMBLE-052)
// ---------------------------------------------------------------------------

describe("createConsistencyChecker", () => {
  describe("factory basics", () => {
    it("creates a checker with no rules", () => {
      const checker = createConsistencyChecker([]);
      expect(checker).toBeDefined();
    });

    it("check() returns empty array with no rules and empty graph", () => {
      const checker = createConsistencyChecker([]);
      const results = checker.check(makeMockGraph());
      expect(results).toHaveLength(0);
    });

    it("isConsistent() returns true for an empty graph with no rules", () => {
      const checker = createConsistencyChecker([]);
      expect(checker.isConsistent(makeMockGraph())).toBe(true);
    });

    it("uses default rules when no argument provided", () => {
      const checker = createConsistencyChecker();
      expect(checker).toBeDefined();
    });
  });

  describe("custom rule integration", () => {
    it("runs a custom rule and returns its ValidationResult", () => {
      const customRule: ConsistencyRule = {
        name: "test-rule",
        check: (_graph: SpecGraph): readonly ValidationResult[] => [
          {
            valid: false,
            severity: "error",
            message: "custom violation",
            source: "test/custom-rule",
          },
        ],
      };
      const checker = createConsistencyChecker([customRule]);
      const results = checker.check(makeMockGraph());
      expect(results).toHaveLength(1);
      expect(results[0]?.source).toBe("test/custom-rule");
    });

    it("isConsistent() returns false when custom rule returns an error", () => {
      const errorRule: ConsistencyRule = {
        name: "always-error",
        check: (): readonly ValidationResult[] => [
          { valid: false, severity: "error", message: "bad", source: "test" },
        ],
      };
      const checker = createConsistencyChecker([errorRule]);
      expect(checker.isConsistent(makeMockGraph())).toBe(false);
    });

    it("isConsistent() returns true for warning-only results", () => {
      const warningRule: ConsistencyRule = {
        name: "warning-only",
        check: (): readonly ValidationResult[] => [
          { valid: true, severity: "warning", message: "heads up", source: "test" },
        ],
      };
      const checker = createConsistencyChecker([warningRule]);
      expect(checker.isConsistent(makeMockGraph())).toBe(true);
    });

    it("aggregates results from multiple rules", () => {
      const ruleA: ConsistencyRule = {
        name: "rule-a",
        check: (): readonly ValidationResult[] => [
          { valid: false, severity: "error", message: "err A", source: "test/a" },
        ],
      };
      const ruleB: ConsistencyRule = {
        name: "rule-b",
        check: (): readonly ValidationResult[] => [
          { valid: true, severity: "warning", message: "warn B", source: "test/b" },
        ],
      };
      const checker = createConsistencyChecker([ruleA, ruleB]);
      const results = checker.check(makeMockGraph());
      expect(results).toHaveLength(2);
    });
  });

  describe("built-in rule: NoContradictions", () => {
    it("passes when detectContradictions returns empty array", () => {
      const checker = createConsistencyChecker();
      const graph = makeMockGraph({ detectContradictions: () => [] });
      const results = checker.check(graph);
      const contradictionErrors = results.filter(r => r.source === "saci/no-contradictions");
      expect(contradictionErrors).toHaveLength(0);
    });

    it("returns error for each contradiction detected", () => {
      const checker = createConsistencyChecker();
      const contradiction: ContradictionResult = {
        entityName: "User",
        conflictingNodes: [
          makeConstraintNode("c1", "max-attempts", "max 3 login attempts"),
          makeConstraintNode("c2", "max-attempts-v2", "max 5 login attempts"),
        ],
        edges: [],
      };
      const graph = makeMockGraph({
        detectContradictions: () => [contradiction],
      });
      const results = checker.check(graph);
      const contradictionErrors = results.filter(r => r.source === "saci/no-contradictions");
      expect(contradictionErrors).toHaveLength(1);
      expect(contradictionErrors[0]?.valid).toBe(false);
      expect(contradictionErrors[0]?.severity).toBe("error");
      expect(contradictionErrors[0]?.message).toContain("User");
    });

    it("returns one error per contradiction (multiple entities)", () => {
      const checker = createConsistencyChecker();
      const c1: ContradictionResult = {
        entityName: "User",
        conflictingNodes: [],
        edges: [],
      };
      const c2: ContradictionResult = {
        entityName: "Order",
        conflictingNodes: [],
        edges: [],
      };
      const graph = makeMockGraph({ detectContradictions: () => [c1, c2] });
      const results = checker.check(graph).filter(r => r.source === "saci/no-contradictions");
      expect(results).toHaveLength(2);
    });
  });

  describe("built-in rule: NoDirectedCycles", () => {
    it("passes when graph is acyclic", () => {
      const checker = createConsistencyChecker();
      const graph = makeMockGraph({ isAcyclic: () => true });
      const results = checker.check(graph).filter(r => r.source === "saci/acyclicity");
      expect(results).toHaveLength(0);
    });

    it("returns error when graph has cycles", () => {
      const checker = createConsistencyChecker();
      const graph = makeMockGraph({ isAcyclic: () => false });
      const results = checker.check(graph).filter(r => r.source === "saci/acyclicity");
      expect(results).toHaveLength(1);
      expect(results[0]?.valid).toBe(false);
      expect(results[0]?.severity).toBe("error");
      expect(results[0]?.message).toContain("cycle");
    });
  });

  describe("built-in rule: MinimumTraceability", () => {
    it("passes when all scenarios have TRACES_TO edges", () => {
      const checker = createConsistencyChecker();
      const scenario = makeScenarioNode("s1", "User can login", "f1");
      const tracesEdge = makeEdge("e1", "TRACES_TO", "s1", "impl-fn");
      const graph = makeMockGraph({
        getNodesByType: (type) => (type === "scenario" ? [scenario] : []),
        getOutEdges: (_nodeId) => [tracesEdge],
      });
      const results = checker.check(graph).filter(r => r.source === "saci/traceability");
      expect(results).toHaveLength(0);
    });

    it("returns warning when a scenario has no TRACES_TO edges", () => {
      const checker = createConsistencyChecker();
      const scenario = makeScenarioNode("s1", "User can login", "f1");
      const graph = makeMockGraph({
        getNodesByType: (type) => (type === "scenario" ? [scenario] : []),
        getOutEdges: (_nodeId) => [],
      });
      const results = checker.check(graph).filter(r => r.source === "saci/traceability");
      expect(results).toHaveLength(1);
      expect(results[0]?.severity).toBe("warning");
      expect(results[0]?.valid).toBe(true);
      expect(results[0]?.message).toContain("User can login");
    });

    it("returns one warning per untraceable scenario", () => {
      const checker = createConsistencyChecker();
      const s1 = makeScenarioNode("s1", "Scenario A", "f1");
      const s2 = makeScenarioNode("s2", "Scenario B", "f1");
      const graph = makeMockGraph({
        getNodesByType: (type) => (type === "scenario" ? [s1, s2] : []),
        getOutEdges: (_nodeId) => [],
      });
      const results = checker.check(graph).filter(r => r.source === "saci/traceability");
      expect(results).toHaveLength(2);
    });

    it("only warns for scenarios missing TRACES_TO (ignores other edge types)", () => {
      const checker = createConsistencyChecker();
      const scenario = makeScenarioNode("s1", "Checkout", "f1");
      const containsEdge = makeEdge("e1", "CONTAINS", "f1", "s1");
      const graph = makeMockGraph({
        getNodesByType: (type) => (type === "scenario" ? [scenario] : []),
        getOutEdges: (_nodeId) => [containsEdge],
      });
      const results = checker.check(graph).filter(r => r.source === "saci/traceability");
      expect(results).toHaveLength(1);
      expect(results[0]?.severity).toBe("warning");
    });

    it("no scenarios → no traceability warnings", () => {
      const checker = createConsistencyChecker();
      const graph = makeMockGraph({
        getNodesByType: (_type) => [],
      });
      const results = checker.check(graph).filter(r => r.source === "saci/traceability");
      expect(results).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
// 3. AtomicWriter tests (AMBLE-053, AMBLE-054)
// ---------------------------------------------------------------------------

describe("AtomicWriter", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "amble-saci-test-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  const noopBuildGraph = (_frags: readonly SpecFragment[]): SpecGraph =>
    makeMockGraph();

  const passingChecker: ConsistencyChecker = {
    check: (_graph: SpecGraph): readonly ValidationResult[] => [],
    isConsistent: (_graph: SpecGraph): boolean => true,
  };

  const failingChecker: ConsistencyChecker = {
    check: (_graph: SpecGraph): readonly ValidationResult[] => [
      {
        valid: false,
        severity: "error",
        message: "contradiction detected",
        source: "saci/no-contradictions",
      },
    ],
    isConsistent: (_graph: SpecGraph): boolean => false,
  };

  const warningChecker: ConsistencyChecker = {
    check: (_graph: SpecGraph): readonly ValidationResult[] => [
      {
        valid: true,
        severity: "warning",
        message: "no TRACES_TO edge",
        source: "saci/traceability",
      },
    ],
    isConsistent: (_graph: SpecGraph): boolean => true,
  };

  describe("empty changeset", () => {
    it("returns success with 0 features when changeset is empty", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([]);
      const result = await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.featuresWritten).toHaveLength(0);
      }
    });

    it("does not create any files for empty changeset", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([]);
      await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      expect(nodeFs.readdirSync(tmpDir)).toHaveLength(0);
    });
  });

  describe("single fragment write", () => {
    it("returns success with feature in featuresWritten", async () => {
      const writer = createAtomicWriter();
      const frag = makeFragment("auth-login");
      const cs = createChangeSet([{ featureName: "auth-login", fragment: frag }]);
      const result = await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.featuresWritten).toContain("auth-login");
      }
    });

    it("writes fragment.json to <specsDir>/<featureName>/.amble/fragment.json", async () => {
      const writer = createAtomicWriter();
      const frag = makeFragment("auth-login");
      const cs = createChangeSet([{ featureName: "auth-login", fragment: frag }]);
      await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      const fragmentPath = join(tmpDir, "auth-login", ".amble", "fragment.json");
      expect(nodeFs.existsSync(fragmentPath)).toBe(true);
    });

    it("written fragment.json contains correct content", async () => {
      const writer = createAtomicWriter();
      const frag = makeFragment("auth-login");
      const cs = createChangeSet([{ featureName: "auth-login", fragment: frag }]);
      await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      const fragmentPath = join(tmpDir, "auth-login", ".amble", "fragment.json");
      const written = JSON.parse(nodeFs.readFileSync(fragmentPath, "utf-8")) as SpecFragment;
      expect(written.feature).toBe("auth-login");
      expect(written.schema_version).toBe(1);
    });

    it("does not leave .tmp files after successful write", async () => {
      const writer = createAtomicWriter();
      const frag = makeFragment("auth-login");
      const cs = createChangeSet([{ featureName: "auth-login", fragment: frag }]);
      await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      const ambleDir = join(tmpDir, "auth-login", ".amble");
      const files = nodeFs.readdirSync(ambleDir);
      expect(files.some(f => f.endsWith(".tmp"))).toBe(false);
    });
  });

  describe("multiple fragments write", () => {
    it("returns success with all features in featuresWritten", async () => {
      const writer = createAtomicWriter();
      const features = ["auth-login", "payment-checkout", "user-profile"];
      const cs = createChangeSet(
        features.map(f => ({ featureName: f, fragment: makeFragment(f) })),
      );
      const result = await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.featuresWritten).toHaveLength(3);
        for (const f of features) {
          expect(result.featuresWritten).toContain(f);
        }
      }
    });

    it("creates fragment.json for all features", async () => {
      const writer = createAtomicWriter();
      const features = ["auth-login", "payment-checkout"];
      const cs = createChangeSet(
        features.map(f => ({ featureName: f, fragment: makeFragment(f) })),
      );
      await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      for (const f of features) {
        const p = join(tmpDir, f, ".amble", "fragment.json");
        expect(nodeFs.existsSync(p)).toBe(true);
      }
    });
  });

  describe("validation failure — no writes", () => {
    it("returns AtomicWriteError when checker returns error", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      const result = await writer.write(tmpDir, cs, noopBuildGraph, failingChecker);
      expect(result.success).toBe(false);
    });

    it("AtomicWriteError has the validation results", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      const result = await writer.write(tmpDir, cs, noopBuildGraph, failingChecker);
      if (!result.success) {
        expect(result.validationResults).toHaveLength(1);
        expect(result.validationResults[0]?.source).toBe("saci/no-contradictions");
      }
    });

    it("AtomicWriteError has empty featuresWritten", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      const result = await writer.write(tmpDir, cs, noopBuildGraph, failingChecker);
      if (!result.success) {
        expect(result.featuresWritten).toHaveLength(0);
      }
    });

    it("does NOT write any files when validation fails", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      await writer.write(tmpDir, cs, noopBuildGraph, failingChecker);
      const fragmentPath = join(tmpDir, "auth-login", ".amble", "fragment.json");
      expect(nodeFs.existsSync(fragmentPath)).toBe(false);
    });

    it("no .tmp files remain after validation failure", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      await writer.write(tmpDir, cs, noopBuildGraph, failingChecker);
      // Even the directory shouldn't have tmp files
      const ambleDir = join(tmpDir, "auth-login", ".amble");
      if (nodeFs.existsSync(ambleDir)) {
        const files = nodeFs.readdirSync(ambleDir);
        expect(files.some(f => f.endsWith(".tmp"))).toBe(false);
      }
    });
  });

  describe("warning-only results still succeed", () => {
    it("returns success when checker returns only warnings", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      const result = await writer.write(tmpDir, cs, noopBuildGraph, warningChecker);
      expect(result.success).toBe(true);
    });

    it("writes files when checker returns only warnings", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      await writer.write(tmpDir, cs, noopBuildGraph, warningChecker);
      const fragmentPath = join(tmpDir, "auth-login", ".amble", "fragment.json");
      expect(nodeFs.existsSync(fragmentPath)).toBe(true);
    });
  });

  describe("no checker provided", () => {
    it("succeeds without checker parameter", async () => {
      const writer = createAtomicWriter();
      const cs = createChangeSet([
        { featureName: "auth-login", fragment: makeFragment("auth-login") },
      ]);
      const result = await writer.write(tmpDir, cs, noopBuildGraph);
      expect(result.success).toBe(true);
    });
  });

  describe("mid-write crash simulation", () => {
    it("returns AtomicWriteError and cleans up .tmp files when renameSync throws mid-write", async () => {
      const features = ["feature-a", "feature-b", "feature-c"];
      const cs = createChangeSet(
        features.map(f => ({ featureName: f, fragment: makeFragment(f) })),
      );

      // Inject a crashing renameSync — fails on the 2nd call
      let callCount = 0;
      const writer = createAtomicWriter({
        renameSync: (oldPath, newPath) => {
          callCount++;
          if (callCount === 2) {
            throw new Error("simulated disk failure on second rename");
          }
          nodeFs.renameSync(oldPath, newPath);
        },
      });

      const result = await writer.write(tmpDir, cs, noopBuildGraph, passingChecker);
      expect(result.success).toBe(false);

      // No .tmp files should remain anywhere in tmpDir
      const allTmpFiles: string[] = [];
      function collectTmpFiles(dir: string): void {
        if (!nodeFs.existsSync(dir)) return;
        for (const entry of nodeFs.readdirSync(dir)) {
          const fullPath = join(dir, entry);
          if (nodeFs.statSync(fullPath).isDirectory()) {
            collectTmpFiles(fullPath);
          } else if (entry.endsWith(".tmp")) {
            allTmpFiles.push(fullPath);
          }
        }
      }
      collectTmpFiles(tmpDir);
      expect(allTmpFiles).toHaveLength(0);
    });
  });

  describe("CLI integration pattern — real graph builder + createConsistencyChecker", () => {
    const realBuildGraph = (frags: readonly SpecFragment[]): SpecGraph =>
      createSpecGraphBuilder().addFragments(frags).build();

    it("succeeds writing a valid fragment with real graph builder and default checker", async () => {
      const writer = createAtomicWriter();
      const checker = createConsistencyChecker();
      const frag: SpecFragment = {
        schema_version: 1,
        amble_version: "0.1.0",
        feature: "auth-valid",
        nodes: [
          { id: "f1", type: "feature", name: "Auth" },
          { id: "s1", type: "scenario", name: "Login", featureId: "f1" },
        ],
        edges: [
          { id: "e1", type: "CONTAINS", source: "f1", target: "s1" },
        ],
        cross_refs: [],
      };
      const cs = createChangeSet([{ featureName: "auth-valid", fragment: frag }]);
      const result = await writer.write(tmpDir, cs, realBuildGraph, checker);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.featuresWritten).toContain("auth-valid");
      }
    });

    it("returns AtomicWriteError when fragment introduces a directed cycle", async () => {
      const writer = createAtomicWriter();
      const checker = createConsistencyChecker();
      const cyclicFrag: SpecFragment = {
        schema_version: 1,
        amble_version: "0.1.0",
        feature: "cyclic",
        nodes: [
          { id: "fc1", type: "feature", name: "Cyclic" },
          { id: "sc1", type: "scenario", name: "A", featureId: "fc1" },
          { id: "sc2", type: "scenario", name: "B", featureId: "fc1" },
        ],
        edges: [
          { id: "cyc1", type: "DEPENDS_ON", source: "sc1", target: "sc2" },
          { id: "cyc2", type: "DEPENDS_ON", source: "sc2", target: "sc1" },
        ],
        cross_refs: [],
      };
      const cs = createChangeSet([{ featureName: "cyclic", fragment: cyclicFrag }]);
      const result = await writer.write(tmpDir, cs, realBuildGraph, checker);
      expect(result.success).toBe(false);
      if (!result.success) {
        const acyclicityError = result.validationResults.find(
          (r) => r.source === "saci/acyclicity",
        );
        expect(acyclicityError).toBeDefined();
        expect(acyclicityError?.valid).toBe(false);
      }
    });

    it("returns AtomicWriteError when SHARES_STATE_WITH + contradicting constraints", async () => {
      const writer = createAtomicWriter();
      const checker = createConsistencyChecker();
      const contradictFrag: SpecFragment = {
        schema_version: 1,
        amble_version: "0.1.0",
        feature: "conflict",
        nodes: [
          { id: "fx1", type: "feature", name: "Conflict" },
          { id: "sx1", type: "scenario", name: "ScenA", featureId: "fx1" },
          { id: "sx2", type: "scenario", name: "ScenB", featureId: "fx1" },
          { id: "ex1", type: "entity", name: "balance", references: ["sx1", "sx2"] },
          { id: "cx1", type: "constraint", name: "maxBal", rule: "must be >= 100", appliesTo: ["sx1"] },
          { id: "cx2", type: "constraint", name: "minBal", rule: "must be < 50", appliesTo: ["sx2"] },
        ],
        edges: [
          { id: "exx1", type: "CONTAINS", source: "fx1", target: "sx1" },
          { id: "exx2", type: "CONTAINS", source: "fx1", target: "sx2" },
          { id: "exx3", type: "SHARES_STATE_WITH", source: "sx1", target: "sx2", metadata: { entity: "balance" } },
          { id: "exx4", type: "REFERENCES", source: "sx1", target: "cx1" },
          { id: "exx5", type: "REFERENCES", source: "sx2", target: "cx2" },
        ],
        cross_refs: [],
      };
      const cs = createChangeSet([{ featureName: "conflict", fragment: contradictFrag }]);
      const result = await writer.write(tmpDir, cs, realBuildGraph, checker);
      expect(result.success).toBe(false);
      if (!result.success) {
        const contradictionError = result.validationResults.find(
          (r) => r.source === "saci/no-contradictions",
        );
        expect(contradictionError).toBeDefined();
      }
    });
  });

  describe("buildGraph is called with merged fragments", () => {
    it("passes all merged fragments to buildGraph when there are no existing fragments", async () => {
      const writer = createAtomicWriter();
      const frag = makeFragment("auth-login");
      const cs = createChangeSet([{ featureName: "auth-login", fragment: frag }]);

      let capturedFragments: readonly SpecFragment[] = [];
      const capturingBuildGraph = (frags: readonly SpecFragment[]): SpecGraph => {
        capturedFragments = frags;
        return makeMockGraph();
      };

      await writer.write(tmpDir, cs, capturingBuildGraph, passingChecker);
      expect(capturedFragments.some(f => f.feature === "auth-login")).toBe(true);
    });

    it("changeSet fragment wins over existing fragment with same featureName", async () => {
      const writer = createAtomicWriter();

      // Pre-write an existing fragment
      const existingFrag = makeFragment("auth-login", { nodes: [] });
      const ambleDir = join(tmpDir, "auth-login", ".amble");
      nodeFs.mkdirSync(ambleDir, { recursive: true });
      nodeFs.writeFileSync(
        join(ambleDir, "fragment.json"),
        JSON.stringify(existingFrag),
        "utf-8",
      );

      // New fragment in changeSet has a node
      const newNode = makeEntityNode("e1", "NewEntity");
      const newFrag = makeFragment("auth-login", { nodes: [newNode] });
      const cs = createChangeSet([{ featureName: "auth-login", fragment: newFrag }]);

      let capturedFragments: readonly SpecFragment[] = [];
      const capturingBuildGraph = (frags: readonly SpecFragment[]): SpecGraph => {
        capturedFragments = frags;
        return makeMockGraph();
      };

      await writer.write(tmpDir, cs, capturingBuildGraph, passingChecker);

      // The fragment passed to buildGraph should be the new one (with the node)
      const capturedAuthFrag = capturedFragments.find(f => f.feature === "auth-login");
      expect(capturedAuthFrag?.nodes).toHaveLength(1);
    });
  });
});
