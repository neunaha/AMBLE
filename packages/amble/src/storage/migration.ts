/**
 * Fragment Migration — dispatcher shell for v→v+1 future migrations.
 * No real migrations exist yet; add a new branch when schema_version increments to 2.
 */

import type { SpecFragment, GraphEdge, SpecNode } from "../core/interfaces/index.js";

export function migrateFragment(raw: unknown): SpecFragment {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("migrateFragment: input must be a non-null object");
  }

  const obj = raw as Record<string, unknown>;
  const version = typeof obj["schema_version"] === "number" ? obj["schema_version"] : -1;

  if (version === 1) {
    return {
      schema_version: 1,
      amble_version: (obj["amble_version"] as string) ?? "0.1.0",
      feature: (obj["feature"] as string) ?? "",
      nodes: (obj["nodes"] as readonly SpecNode[]) ?? [],
      edges: (obj["edges"] as readonly GraphEdge[]) ?? [],
      cross_refs: (obj["cross_refs"] as readonly GraphEdge[]) ?? [],
    };
  }

  throw new Error(
    `migrateFragment: unknown schema_version ${version}. Only schema_version 1 is supported.`,
  );
}
