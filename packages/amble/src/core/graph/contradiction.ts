/**
 * Contradiction detection — finds conflicting constraints on shared state.
 * v0.1 strategy: flag any two constraints linked to the same shared-state entity
 * (semantic analysis of rule content is Phase 3 scope).
 */

import type { SpecNode, GraphEdge, ConstraintNode } from "../interfaces/index.js";
import type { ContradictionResult } from "../interfaces/index.js";

export interface GraphAccessor {
  getEdgesByType(type: GraphEdge["type"]): readonly GraphEdge[];
  getOutEdges(nodeId: string): readonly GraphEdge[];
  getNode(id: string): SpecNode | undefined;
}

export function detectGraphContradictions(graph: GraphAccessor): readonly ContradictionResult[] {
  const contradictions: ContradictionResult[] = [];

  const sharesEdges = graph.getEdgesByType("SHARES_STATE_WITH");

  for (const shareEdge of sharesEdges) {
    const entityName = (shareEdge.metadata?.["entity"] as string | undefined) ?? "unknown";

    const scenarioIds = [shareEdge.source, shareEdge.target];
    const constraintNodes: ConstraintNode[] = [];
    const relevantEdges: GraphEdge[] = [shareEdge];

    for (const scenId of scenarioIds) {
      for (const refEdge of graph.getOutEdges(scenId)) {
        if (refEdge.type !== "REFERENCES") continue;
        const target = graph.getNode(refEdge.target);
        if (target?.type === "constraint") {
          constraintNodes.push(target as ConstraintNode);
          relevantEdges.push(refEdge);
        }
      }
    }

    if (constraintNodes.length >= 2) {
      contradictions.push({
        entityName,
        conflictingNodes: constraintNodes,
        edges: relevantEdges,
      });
    }
  }

  return contradictions;
}
