/**
 * Edge Builder — creates intra-feature edges from parsed AST.
 * These are structural relationships the parser already knows:
 *   Feature CONTAINS Scenario
 *   Scenario CONTAINS Step
 *   Entity SHARES_STATE_WITH (when referenced in multiple scenarios)
 */

import type {
  FeatureNode,
  ScenarioNode,
  StepNode,
  EntityNode,
  GraphEdge,
} from "../core/interfaces/index.js";

let edgeCounter = 0;

function nextEdgeId(): string {
  edgeCounter++;
  return `edge-${edgeCounter.toString().padStart(4, "0")}`;
}

export function resetEdgeCounter(): void {
  edgeCounter = 0;
}

export function buildIntraFeatureEdges(
  feature: FeatureNode,
  scenarios: readonly ScenarioNode[],
  steps: readonly StepNode[],
  entities: readonly EntityNode[],
): readonly GraphEdge[] {
  const edges: GraphEdge[] = [];

  // Feature → Scenario (CONTAINS)
  for (const scenario of scenarios) {
    edges.push({
      id: nextEdgeId(),
      type: "CONTAINS" as GraphEdge["type"],
      source: feature.id,
      target: scenario.id,
    });
  }

  // Scenario → Step (CONTAINS)
  for (const step of steps) {
    edges.push({
      id: nextEdgeId(),
      type: "CONTAINS" as GraphEdge["type"],
      source: step.scenarioId,
      target: step.id,
    });
  }

  // Entity SHARES_STATE_WITH — when entity is referenced in 2+ scenarios
  for (const entity of entities) {
    if (entity.references.length >= 2) {
      // Create edges between scenario pairs that share this entity
      for (let i = 0; i < entity.references.length; i++) {
        for (let j = i + 1; j < entity.references.length; j++) {
          edges.push({
            id: nextEdgeId(),
            type: "SHARES_STATE_WITH",
            source: entity.references[i]!,
            target: entity.references[j]!,
            metadata: { entity: entity.name },
          });
        }
      }
    }
  }

  return edges;
}
