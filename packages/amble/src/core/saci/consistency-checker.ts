import type { SpecGraph, SpecNode, ScenarioNode } from "../interfaces/index.js";
import type { ValidationResult } from "../interfaces/index.js";

function nodeLabel(node: SpecNode): string {
  return node.type === "step" ? node.text : node.name;
}

export interface ConsistencyRule {
  readonly name: string;
  check(graph: SpecGraph): readonly ValidationResult[];
}

export interface ConsistencyChecker {
  check(graph: SpecGraph): readonly ValidationResult[];
  isConsistent(graph: SpecGraph): boolean;
}

// ---------------------------------------------------------------------------
// Built-in rules
// ---------------------------------------------------------------------------

const noContradictionsRule: ConsistencyRule = {
  name: "NoContradictions",
  check(graph: SpecGraph): readonly ValidationResult[] {
    return graph.detectContradictions().map((c) => ({
      valid: false,
      severity: "error" as const,
      message: `Entity '${c.entityName}' has conflicting constraints: ${c.conflictingNodes.map(nodeLabel).join(", ")}`,
      source: "saci/no-contradictions",
    }));
  },
};

const noDirectedCyclesRule: ConsistencyRule = {
  name: "NoDirectedCycles",
  check(graph: SpecGraph): readonly ValidationResult[] {
    if (graph.isAcyclic()) return [];
    return [
      {
        valid: false,
        severity: "error",
        message:
          "Spec graph contains dependency cycles — cannot guarantee atomicity",
        source: "saci/acyclicity",
      },
    ];
  },
};

const minimumTraceabilityRule: ConsistencyRule = {
  name: "MinimumTraceability",
  check(graph: SpecGraph): readonly ValidationResult[] {
    const scenarios = graph.getNodesByType("scenario") as readonly ScenarioNode[];
    return scenarios
      .filter(
        (s) =>
          graph.getOutEdges(s.id).every((e) => e.type !== "TRACES_TO"),
      )
      .map((s) => ({
        valid: true,
        severity: "warning" as const,
        message: `Scenario '${s.name}' has no TRACES_TO edge — add code traceability`,
        source: "saci/traceability",
      }));
  },
};

const DEFAULT_RULES: readonly ConsistencyRule[] = [
  noContradictionsRule,
  noDirectedCyclesRule,
  minimumTraceabilityRule,
];

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createConsistencyChecker(
  rules: readonly ConsistencyRule[] = DEFAULT_RULES,
): ConsistencyChecker {
  return {
    check(graph: SpecGraph): readonly ValidationResult[] {
      return rules.flatMap((r) => r.check(graph));
    },
    isConsistent(graph: SpecGraph): boolean {
      return rules
        .flatMap((r) => r.check(graph))
        .every((result) => result.valid || result.severity !== "error");
    },
  };
}
