/**
 * Edge Builder — creates intra-feature edges from parsed AST.
 * Structural relationships:
 *   Feature CONTAINS Scenario
 *   Scenario CONTAINS Step
 *   Step REFERENCES Entity (via entity.references → scenarioId → steps)
 *   Step REFERENCES Constraint (via constraint.appliesTo → scenarioId → steps)
 *   Entity SHARES_STATE_WITH (when referenced in multiple scenarios)
 */

import { randomUUID } from "node:crypto";
import type {
  FeatureNode,
  ScenarioNode,
  StepNode,
  EntityNode,
  ConstraintNode,
  GraphEdge,
} from "../core/interfaces/index.js";

function nextEdgeId(): string {
  return `edge-${randomUUID()}`;
}

// Kept for backwards compatibility — no longer needed with UUID-based IDs
export function resetEdgeCounter(): void {}

export function buildIntraFeatureEdges(
  feature: FeatureNode,
  scenarios: readonly ScenarioNode[],
  steps: readonly StepNode[],
  entities: readonly EntityNode[],
  constraints?: readonly ConstraintNode[],
): readonly GraphEdge[] {
  const edges: GraphEdge[] = [];

  // Feature → Scenario (CONTAINS)
  for (const scenario of scenarios) {
    edges.push({
      id: nextEdgeId(),
      type: "CONTAINS",
      source: feature.id,
      target: scenario.id,
    });
  }

  // Scenario → Step (CONTAINS)
  for (const step of steps) {
    edges.push({
      id: nextEdgeId(),
      type: "CONTAINS",
      source: step.scenarioId,
      target: step.id,
    });
  }

  // Step → Entity (REFERENCES) — link steps to entities they mention
  for (const entity of entities) {
    for (const scenarioId of entity.references) {
      // Find steps in this scenario
      const scenarioSteps = steps.filter((s) => s.scenarioId === scenarioId);
      for (const step of scenarioSteps) {
        // Check if step text contains entity name
        if (step.text.toLowerCase().includes(entity.name.toLowerCase())) {
          edges.push({
            id: nextEdgeId(),
            type: "REFERENCES",
            source: step.id,
            target: entity.id,
            metadata: { entity: entity.name },
          });
        }
      }
    }
  }

  // Step → Constraint (REFERENCES) — link Then-phase steps to constraints via appliesTo.
  //
  // WHY appliesTo-based matching (not exact text match):
  //   The previous implementation used `step.text === constraint.rule` (exact string match).
  //   This virtually never fired for AI-generated specs because:
  //     1. Constraints are written as declarative rules ("balance must not go negative")
  //     2. Then steps are written as observable outcomes ("the account balance is unchanged")
  //     3. Same semantic intent, completely different text
  //   Result: 0 step→constraint REFERENCES edges → all features scored 0/100 on BCSF.
  //
  //   The correct approach: `constraint.appliesTo` already declares "this constraint governs
  //   this scenario." Any Then-phase step in that scenario IS backed by this constraint.
  //   The step→constraint REFERENCES edge makes this explicit in the graph for visualization
  //   and impact analysis.
  //
  // PATTERN TO AVOID IN AMBLE CODEBASE:
  //   Never require exact text equality across independently-generated content (AI or human).
  //   Use structural relationships (IDs, appliesTo arrays) instead of text coincidence.
  if (constraints) {
    // Pre-compute Then-phase step IDs per scenario.
    // A step is "Then-phase" if keyword === "Then", or keyword === "And"/"But" and a
    // prior step in the same scenario had keyword === "Then".
    const thenPhaseStepIds = new Set<string>();
    const lastExplicitKeyword = new Map<string, string>(); // scenarioId → last explicit kw

    // Steps must be processed in document order to correctly track Then-phase.
    // We assume `steps` array is already in document order (parser guarantees this).
    for (const step of steps) {
      if (step.keyword === "When" || step.keyword === "Given") {
        lastExplicitKeyword.set(step.scenarioId, step.keyword);
      } else if (step.keyword === "Then") {
        lastExplicitKeyword.set(step.scenarioId, "Then");
        thenPhaseStepIds.add(step.id);
      } else if (step.keyword === "And" || step.keyword === "But") {
        if (lastExplicitKeyword.get(step.scenarioId) === "Then") {
          thenPhaseStepIds.add(step.id);
        }
      }
    }

    for (const constraint of constraints) {
      for (const scenarioId of constraint.appliesTo) {
        const thenStepsInScenario = steps.filter(
          (s) => s.scenarioId === scenarioId && thenPhaseStepIds.has(s.id),
        );
        for (const step of thenStepsInScenario) {
          edges.push({
            id: nextEdgeId(),
            type: "REFERENCES",
            source: step.id,
            target: constraint.id,
            metadata: { constraint: constraint.name, matchType: "scenario-coverage" },
          });
        }
      }
    }
  }

  // Entity SHARES_STATE_WITH — when entity is referenced in 2+ scenarios
  for (const entity of entities) {
    if (entity.references.length >= 2) {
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
