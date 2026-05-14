import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { migrateFragment } from "../src/storage/migration.js";
import { readFragment } from "../src/storage/fragment-reader.js";
import type { SpecFragment } from "../src/core/interfaces/index.js";

describe("migrateFragment", () => {
  // --- schema_version: 0 → 1 ---

  it("migrates schema_version: 0 to 1", () => {
    const raw = {
      schema_version: 0,
      amble_version: "0.0.1",
      feature: "auth",
      nodes: [],
      edges: [],
    };
    const result = migrateFragment(raw);
    expect(result.schema_version).toBe(1);
  });

  it("preserves feature name during migration", () => {
    const raw = { schema_version: 0, amble_version: "0.0.1", feature: "payment-checkout", nodes: [], edges: [] };
    const result = migrateFragment(raw);
    expect(result.feature).toBe("payment-checkout");
  });

  it("preserves nodes during migration", () => {
    const raw = {
      schema_version: 0,
      amble_version: "0.0.1",
      feature: "auth",
      nodes: [{ id: "f1", type: "feature", name: "Auth" }],
      edges: [],
    };
    const result = migrateFragment(raw);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]?.id).toBe("f1");
  });

  it("sets amble_version to 0.1.0 during migration", () => {
    const raw = { schema_version: 0, amble_version: "0.0.1", feature: "auth", nodes: [], edges: [] };
    const result = migrateFragment(raw);
    expect(result.amble_version).toBe("0.1.0");
  });

  it("adds empty cross_refs during migration when missing", () => {
    const raw = { schema_version: 0, amble_version: "0.0.1", feature: "auth", nodes: [], edges: [] };
    const result = migrateFragment(raw);
    expect(result.cross_refs).toEqual([]);
  });

  it("preserves cross_refs during migration if present", () => {
    const raw = {
      schema_version: 0,
      amble_version: "0.0.1",
      feature: "auth",
      nodes: [],
      edges: [],
      cross_refs: [{ id: "cr1", type: "DEPENDS_ON", source: "s1", target: "f2" }],
    };
    const result = migrateFragment(raw);
    expect(result.cross_refs).toHaveLength(1);
  });

  // --- missing schema_version ---

  it("migrates missing schema_version (treats as 0)", () => {
    const raw = { amble_version: "0.0.1", feature: "auth", nodes: [], edges: [] };
    const result = migrateFragment(raw);
    expect(result.schema_version).toBe(1);
  });

  // --- already version 1 ---

  it("returns version 1 fragment unchanged", () => {
    const fragment: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "auth",
      nodes: [{ id: "f1", type: "feature", name: "Auth" }],
      edges: [],
      cross_refs: [],
    };
    const result = migrateFragment(fragment);
    expect(result.schema_version).toBe(1);
    expect(result.nodes).toHaveLength(1);
  });

  it("throws for unknown input shapes that cannot be migrated", () => {
    expect(() => migrateFragment(null)).toThrow();
    expect(() => migrateFragment("invalid")).toThrow();
    expect(() => migrateFragment(42)).toThrow();
  });
});

describe("readFragment with migration", () => {
  let testDir: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-migration-test-"));
    specsDir = join(testDir, "specs");
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it("readFragment auto-migrates schema_version: 0 fragments", () => {
    const dir = join(specsDir, "old-feat", ".amble");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "fragment.json"),
      JSON.stringify({ schema_version: 0, amble_version: "0.0.1", feature: "old-feat", nodes: [], edges: [] }),
      "utf-8",
    );
    const result = readFragment(specsDir, "old-feat");
    expect(result.schema_version).toBe(1);
    expect(result.feature).toBe("old-feat");
  });

  it("readFragment auto-migrates fragments with missing schema_version", () => {
    const dir = join(specsDir, "legacy", ".amble");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "fragment.json"),
      JSON.stringify({ amble_version: "0.0.1", feature: "legacy", nodes: [], edges: [] }),
      "utf-8",
    );
    const result = readFragment(specsDir, "legacy");
    expect(result.schema_version).toBe(1);
  });
});
