/**
 * Fragment Migration — upgrades fragment.json from older schema versions to current.
 * Triggered by readFragment when schema_version < 1 or missing.
 */

import type { SpecFragment, GraphEdge, SpecNode } from "../core/interfaces/index.js";

export function migrateFragment(raw: unknown): SpecFragment {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("migrateFragment: input must be a non-null object");
  }

  const obj = raw as Record<string, unknown>;
  const version = typeof obj["schema_version"] === "number" ? obj["schema_version"] : 0;

  if (version >= 1) {
    // Already current — cast and return with defaults filled in
    return {
      schema_version: 1,
      amble_version: (obj["amble_version"] as string) ?? "0.1.0",
      feature: (obj["feature"] as string) ?? "",
      nodes: (obj["nodes"] as readonly SpecNode[]) ?? [],
      edges: (obj["edges"] as readonly GraphEdge[]) ?? [],
      cross_refs: (obj["cross_refs"] as readonly GraphEdge[]) ?? [],
    };
  }

  // Migrate from version 0 (or missing) → 1
  return {
    schema_version: 1,
    amble_version: "0.1.0",
    feature: (obj["feature"] as string) ?? "",
    nodes: (obj["nodes"] as readonly SpecNode[]) ?? [],
    edges: (obj["edges"] as readonly GraphEdge[]) ?? [],
    cross_refs: (obj["cross_refs"] as readonly GraphEdge[]) ?? [],
  };
}
