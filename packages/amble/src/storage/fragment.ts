/**
 * Fragment creator — builds fragment.json with schema_version.
 * Includes cross_refs field for Phase 2 cross-feature edge storage.
 */

import type { SpecNode, GraphEdge, SpecFragment } from "../core/interfaces/index.js";

export function createFragment(
  featureName: string,
  nodes: readonly SpecNode[],
  edges: readonly GraphEdge[],
  crossRefs?: readonly GraphEdge[],
  gherkinSource?: string,
): SpecFragment {
  return {
    schema_version: 1,
    amble_version: "0.5.0",
    feature: featureName,
    nodes,
    edges,
    cross_refs: crossRefs ?? [],
    ...(gherkinSource !== undefined ? { gherkinSource } : {}),
  };
}
