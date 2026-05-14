import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFragment } from "../src/storage/fragment-reader.js";
import type { SpecFragment } from "../src/core/interfaces/index.js";

const VALID_FRAGMENT: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "auth-login",
  nodes: [
    { id: "f1", type: "feature", name: "User Authentication" },
    { id: "s1", type: "scenario", name: "Valid login", featureId: "f1" },
  ],
  edges: [
    { id: "e1", type: "CONTAINS", source: "f1", target: "s1" },
  ],
  cross_refs: [],
};

describe("readFragment", () => {
  let testDir: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-frag-test-"));
    specsDir = join(testDir, "specs");
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  function writeFragment(featureName: string, content: unknown): void {
    const dir = join(specsDir, featureName, ".amble");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "fragment.json"), JSON.stringify(content), "utf-8");
  }

  // --- Happy path ---

  it("reads a valid fragment.json and returns SpecFragment", () => {
    writeFragment("auth-login", VALID_FRAGMENT);
    const result = readFragment(specsDir, "auth-login");
    expect(result.schema_version).toBe(1);
    expect(result.feature).toBe("auth-login");
    expect(result.nodes).toHaveLength(2);
    expect(result.edges).toHaveLength(1);
  });

  it("returns correct feature name", () => {
    writeFragment("payment-checkout", { ...VALID_FRAGMENT, feature: "payment-checkout" });
    const result = readFragment(specsDir, "payment-checkout");
    expect(result.feature).toBe("payment-checkout");
  });

  it("returns nodes with correct types", () => {
    writeFragment("auth-login", VALID_FRAGMENT);
    const result = readFragment(specsDir, "auth-login");
    const feature = result.nodes.find((n) => n.type === "feature");
    const scenario = result.nodes.find((n) => n.type === "scenario");
    expect(feature).toBeDefined();
    expect(scenario).toBeDefined();
  });

  it("returns empty nodes array when fragment has no nodes", () => {
    writeFragment("empty-feat", { ...VALID_FRAGMENT, nodes: [], edges: [], feature: "empty-feat" });
    const result = readFragment(specsDir, "empty-feat");
    expect(result.nodes).toHaveLength(0);
    expect(result.edges).toHaveLength(0);
  });

  it("reads cross_refs field when present", () => {
    const withCrossRefs: SpecFragment = {
      ...VALID_FRAGMENT,
      cross_refs: [{ id: "cr1", type: "DEPENDS_ON", source: "f1", target: "f2" }],
    };
    writeFragment("auth-login", withCrossRefs);
    const result = readFragment(specsDir, "auth-login");
    expect(result.cross_refs).toHaveLength(1);
  });

  it("returns empty cross_refs when field is missing", () => {
    const noCrossRefs = { ...VALID_FRAGMENT };
    const { cross_refs: _omit, ...fragNoCrossRefs } = noCrossRefs;
    writeFragment("auth-login", fragNoCrossRefs);
    const result = readFragment(specsDir, "auth-login");
    expect(result.cross_refs).toEqual([]);
  });

  it("reads all 6 node types successfully", () => {
    const allNodes: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "full-feat",
      nodes: [
        { id: "f1", type: "feature", name: "Full Feature" },
        { id: "s1", type: "scenario", name: "Scenario", featureId: "f1" },
        { id: "st1", type: "step", keyword: "Given", text: "a user", scenarioId: "s1" },
        { id: "e1", type: "entity", name: "user", references: ["s1"] },
        { id: "c1", type: "constraint", name: "must be locked", rule: "must be locked", appliesTo: ["s1"] },
        { id: "i1", type: "interface", name: "POST /api/login", method: "POST", path: "/api/login" },
      ],
      edges: [],
      cross_refs: [],
    };
    writeFragment("full-feat", allNodes);
    const result = readFragment(specsDir, "full-feat");
    expect(result.nodes).toHaveLength(6);
  });

  // --- Error cases ---

  it("throws when feature directory does not exist", () => {
    expect(() => readFragment(specsDir, "nonexistent")).toThrow();
  });

  it("throws with descriptive error when file is missing", () => {
    mkdirSync(join(specsDir, "auth-login", ".amble"), { recursive: true });
    expect(() => readFragment(specsDir, "auth-login")).toThrow(/not found|ENOENT|missing/i);
  });

  it("throws when fragment.json is not valid JSON", () => {
    const dir = join(specsDir, "bad-json", ".amble");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "fragment.json"), "this is not json", "utf-8");
    expect(() => readFragment(specsDir, "bad-json")).toThrow();
  });

  it("auto-migrates missing schema_version (treats as 0)", () => {
    const { schema_version: _omit, ...noVersion } = VALID_FRAGMENT;
    writeFragment("auth-login", noVersion);
    const result = readFragment(specsDir, "auth-login");
    expect(result.schema_version).toBe(1);
  });

  it("auto-migrates schema_version: 0 to 1 instead of throwing", () => {
    writeFragment("auth-login", { ...VALID_FRAGMENT, schema_version: 0 });
    const result = readFragment(specsDir, "auth-login");
    expect(result.schema_version).toBe(1);
  });

  it("throws when feature field is missing", () => {
    const { feature: _omit, ...noFeature } = VALID_FRAGMENT;
    writeFragment("auth-login", noFeature);
    expect(() => readFragment(specsDir, "auth-login")).toThrow();
  });

  it("throws when nodes field is not an array", () => {
    writeFragment("auth-login", { ...VALID_FRAGMENT, nodes: "not-an-array" });
    expect(() => readFragment(specsDir, "auth-login")).toThrow();
  });

  it("throws when edges field is not an array", () => {
    writeFragment("auth-login", { ...VALID_FRAGMENT, edges: "not-an-array" });
    expect(() => readFragment(specsDir, "auth-login")).toThrow();
  });

  it("throws when a node has an unknown type", () => {
    writeFragment("auth-login", {
      ...VALID_FRAGMENT,
      nodes: [{ id: "x1", type: "unknown-type", name: "Bad Node" }],
    });
    expect(() => readFragment(specsDir, "auth-login")).toThrow();
  });

  it("throws when an edge has an unknown type", () => {
    writeFragment("auth-login", {
      ...VALID_FRAGMENT,
      edges: [{ id: "x1", type: "INVALID_EDGE_TYPE", source: "f1", target: "s1" }],
    });
    expect(() => readFragment(specsDir, "auth-login")).toThrow();
  });
});
