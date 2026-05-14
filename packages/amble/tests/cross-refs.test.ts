import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeCrossRefs, readCrossRefs } from "../src/storage/cross-refs-writer.js";
import { buildCrossFeatureEdges } from "../src/parser/cross-feature-edge-builder.js";
import type { GraphEdge, SpecFragment } from "../src/core/interfaces/index.js";

const SAMPLE_EDGES: readonly GraphEdge[] = [
  { id: "cr1", type: "DEPENDS_ON", source: "feat-a-s1", target: "feat-b-f1" },
  { id: "cr2", type: "SHARES_STATE_WITH", source: "feat-a-e1", target: "feat-c-e1" },
];

describe("cross-refs-writer", () => {
  let testDir: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-xrefs-test-"));
    specsDir = join(testDir, "specs");
    mkdirSync(specsDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  describe("writeCrossRefs + readCrossRefs", () => {
    it("writes and reads back cross-feature edges", () => {
      writeCrossRefs(specsDir, SAMPLE_EDGES);
      const edges = readCrossRefs(specsDir);
      expect(edges).toHaveLength(2);
      expect(edges.some((e) => e.id === "cr1")).toBe(true);
      expect(edges.some((e) => e.id === "cr2")).toBe(true);
    });

    it("writes empty edge list", () => {
      writeCrossRefs(specsDir, []);
      const edges = readCrossRefs(specsDir);
      expect(edges).toHaveLength(0);
    });

    it("overwrites existing cross-refs", () => {
      writeCrossRefs(specsDir, SAMPLE_EDGES);
      const newEdge: GraphEdge = { id: "cr3", type: "TRIGGERS", source: "feat-d-e1", target: "feat-e-e1" };
      writeCrossRefs(specsDir, [newEdge]);
      const edges = readCrossRefs(specsDir);
      expect(edges).toHaveLength(1);
      expect(edges[0]?.id).toBe("cr3");
    });

    it("preserves edge type, source, target", () => {
      writeCrossRefs(specsDir, SAMPLE_EDGES);
      const edges = readCrossRefs(specsDir);
      const cr1 = edges.find((e) => e.id === "cr1");
      expect(cr1?.type).toBe("DEPENDS_ON");
      expect(cr1?.source).toBe("feat-a-s1");
      expect(cr1?.target).toBe("feat-b-f1");
    });

    it("creates specs/.amble/ directory if missing", () => {
      const { existsSync } = require("node:fs") as typeof import("node:fs");
      writeCrossRefs(specsDir, SAMPLE_EDGES);
      expect(existsSync(join(specsDir, ".amble", "cross-refs.json"))).toBe(true);
    });

    it("preserves edge metadata when present", () => {
      const edgeWithMeta: GraphEdge = {
        id: "cr5",
        type: "DEPENDS_ON",
        source: "s1",
        target: "f2",
        metadata: { reason: "payment-auth dependency" },
      };
      writeCrossRefs(specsDir, [edgeWithMeta]);
      const edges = readCrossRefs(specsDir);
      expect(edges[0]?.metadata?.["reason"]).toBe("payment-auth dependency");
    });
  });

  describe("cross-refs.json schema", () => {
    it("has schema_version: 1", () => {
      const { readFileSync } = require("node:fs") as typeof import("node:fs");
      writeCrossRefs(specsDir, SAMPLE_EDGES);
      const raw = JSON.parse(readFileSync(join(specsDir, ".amble", "cross-refs.json"), "utf-8")) as Record<string, unknown>;
      expect(raw["schema_version"]).toBe(1);
    });

    it("has edges array", () => {
      const { readFileSync } = require("node:fs") as typeof import("node:fs");
      writeCrossRefs(specsDir, SAMPLE_EDGES);
      const raw = JSON.parse(readFileSync(join(specsDir, ".amble", "cross-refs.json"), "utf-8")) as Record<string, unknown>;
      expect(Array.isArray(raw["edges"])).toBe(true);
    });
  });

  describe("readCrossRefs", () => {
    it("returns empty array when no cross-refs.json exists", () => {
      expect(readCrossRefs(specsDir)).toHaveLength(0);
    });

    it("returns empty array when specsDir does not exist", () => {
      expect(readCrossRefs(join(testDir, "nonexistent"))).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
// buildCrossFeatureEdges tests
// ---------------------------------------------------------------------------

function makeFragment(feature: string, entityNames: string[], featureId: string): SpecFragment {
  return {
    schema_version: 1,
    amble_version: "0.1.0",
    feature,
    nodes: [
      { id: featureId, type: "feature", name: feature },
      ...entityNames.map((name, i) => ({
        id: `${featureId}-ent-${i}`,
        type: "entity" as const,
        name,
        references: [],
      })),
    ],
    edges: [],
    cross_refs: [],
  };
}

describe("buildCrossFeatureEdges", () => {
  it("returns empty array for empty fragments", () => {
    expect(buildCrossFeatureEdges([])).toHaveLength(0);
  });

  it("returns empty array when no entities are shared across features", () => {
    const fragA = makeFragment("auth", ["user"], "feat-a");
    const fragB = makeFragment("payment", ["invoice"], "feat-b");
    expect(buildCrossFeatureEdges([fragA, fragB])).toHaveLength(0);
  });

  it("creates one REFERENCES edge between features sharing an entity", () => {
    const fragA = makeFragment("auth", ["user"], "feat-a");
    const fragB = makeFragment("payment", ["user"], "feat-b");
    const edges = buildCrossFeatureEdges([fragA, fragB]);
    expect(edges).toHaveLength(1);
    expect(edges[0]?.type).toBe("REFERENCES");
    const sourceAndTarget = new Set([edges[0]?.source, edges[0]?.target]);
    expect(sourceAndTarget.has("feat-a")).toBe(true);
    expect(sourceAndTarget.has("feat-b")).toBe(true);
  });

  it("stores the shared entity name in edge metadata", () => {
    const fragA = makeFragment("auth", ["user"], "feat-a");
    const fragB = makeFragment("payment", ["user"], "feat-b");
    const edges = buildCrossFeatureEdges([fragA, fragB]);
    expect(edges[0]?.metadata?.["entity"]).toBe("user");
  });

  it("creates 3 REFERENCES edges for entity shared across 3 features (all pairs)", () => {
    const fragA = makeFragment("auth", ["user"], "feat-a");
    const fragB = makeFragment("payment", ["user"], "feat-b");
    const fragC = makeFragment("profile", ["user"], "feat-c");
    const edges = buildCrossFeatureEdges([fragA, fragB, fragC]);
    expect(edges).toHaveLength(3);
  });

  it("generates unique IDs for each edge", () => {
    const fragA = makeFragment("auth", ["user"], "feat-a");
    const fragB = makeFragment("payment", ["user", "invoice"], "feat-b");
    const fragC = makeFragment("profile", ["user", "invoice"], "feat-c");
    const edges = buildCrossFeatureEdges([fragA, fragB, fragC]);
    const ids = new Set(edges.map((e) => e.id));
    expect(ids.size).toBe(edges.length);
  });

  it("ignores fragments without a feature node", () => {
    const noFeatureNode: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "orphan",
      nodes: [{ id: "ent-x", type: "entity", name: "user", references: [] }],
      edges: [],
      cross_refs: [],
    };
    const fragA = makeFragment("auth", ["user"], "feat-a");
    const edges = buildCrossFeatureEdges([noFeatureNode, fragA]);
    expect(edges).toHaveLength(0);
  });

  it("does not create duplicate edges for same feature pair with multiple shared entities", () => {
    const fragA = makeFragment("auth", ["user", "session"], "feat-a");
    const fragB = makeFragment("payment", ["user", "session"], "feat-b");
    const edges = buildCrossFeatureEdges([fragA, fragB]);
    // 2 entities shared → 2 edges (one per entity)
    expect(edges).toHaveLength(2);
  });
});
