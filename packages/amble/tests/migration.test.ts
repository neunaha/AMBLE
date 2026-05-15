import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { migrateFragment } from "../src/storage/migration.js";
import type { SpecFragment } from "../src/core/interfaces/index.js";

describe("migrateFragment", () => {
  // --- schema_version: 1 (current) passthrough ---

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
    expect(result.feature).toBe("auth");
  });

  it("fills in defaults for optional fields on version 1 fragment", () => {
    const raw = { schema_version: 1, feature: "auth", nodes: [], edges: [] };
    const result = migrateFragment(raw);
    expect(result.amble_version).toBe("0.1.0");
    expect(result.cross_refs).toEqual([]);
  });

  // --- unknown / unsupported schema_version throws ---

  it("throws for schema_version 0 (no longer auto-migrated)", () => {
    const raw = { schema_version: 0, amble_version: "0.0.1", feature: "auth", nodes: [], edges: [] };
    expect(() => migrateFragment(raw)).toThrow("unknown schema_version");
  });

  it("throws for missing schema_version", () => {
    const raw = { amble_version: "0.0.1", feature: "auth", nodes: [], edges: [] };
    expect(() => migrateFragment(raw)).toThrow("unknown schema_version");
  });

  it("throws for a future unknown schema_version", () => {
    const raw = { schema_version: 99, feature: "auth", nodes: [], edges: [] };
    expect(() => migrateFragment(raw)).toThrow("unknown schema_version");
  });

  // --- non-object inputs throw ---

  it("throws for null input", () => {
    expect(() => migrateFragment(null)).toThrow();
  });

  it("throws for string input", () => {
    expect(() => migrateFragment("invalid")).toThrow();
  });

  it("throws for number input", () => {
    expect(() => migrateFragment(42)).toThrow();
  });
});
