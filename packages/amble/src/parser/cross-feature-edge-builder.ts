/**
 * Cross-feature edge builder — detects entities shared across features
 * and creates REFERENCES edges between their feature nodes.
 * Called by `amble graph rebuild` to populate cross_refs.
 */

import type { SpecFragment, GraphEdge, FeatureNode } from "../core/interfaces/index.js";

function crossRefId(entityName: string, srcId: string, tgtId: string): string {
  return `cross-ref-${entityName}-${srcId}-${tgtId}`;
}

export function buildCrossFeatureEdges(fragments: readonly SpecFragment[]): readonly GraphEdge[] {
  // Build index: entityName → [{featureName, featureNodeId}]
  const entityIndex = new Map<string, Array<{ featureName: string; featureNodeId: string }>>();

  for (const fragment of fragments) {
    const featureNode = fragment.nodes.find((n): n is FeatureNode => n.type === "feature");
    if (!featureNode) continue;

    for (const node of fragment.nodes) {
      if (node.type !== "entity") continue;
      const entries = entityIndex.get(node.name) ?? [];
      if (!entries.some((e) => e.featureName === fragment.feature)) {
        entries.push({ featureName: fragment.feature, featureNodeId: featureNode.id });
      }
      entityIndex.set(node.name, entries);
    }
  }

  const edges: GraphEdge[] = [];

  for (const [entityName, entries] of entityIndex) {
    if (entries.length < 2) continue;
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        edges.push({
          id: crossRefId(entityName, entries[i]!.featureNodeId, entries[j]!.featureNodeId),
          type: "REFERENCES",
          source: entries[i]!.featureNodeId,
          target: entries[j]!.featureNodeId,
          metadata: { entity: entityName },
        });
      }
    }
  }

  return edges;
}
