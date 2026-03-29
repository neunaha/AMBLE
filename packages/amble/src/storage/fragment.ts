/**
 * Fragment creator — builds fragment.json with schema_version.
 * Basic for Phase 1. Phase 2 adds cross-feature edges and index.
 */

import type { SpecNode, GraphEdge, SpecFragment } from "../core/interfaces/index.js";

export function createFragment(
  featureName: string,
  nodes: readonly SpecNode[],
  edges: readonly GraphEdge[],
): SpecFragment {
  return {
    schema_version: 1,
    amble_version: "0.1.0",
    feature: featureName,
    nodes,
    edges,
  };
}
