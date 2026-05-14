/**
 * Spec Graph node and edge types — the data model for GS-BDD.
 * Used by parser/, graph/, storage/, and generate/.
 */

export type NodeType =
  | "feature"
  | "scenario"
  | "step"
  | "entity"
  | "constraint"
  | "interface";

export type EdgeType =
  | "CONTAINS"          // Feature→Scenario, Scenario→Step (structural)
  | "REFERENCES"        // Step→Entity, Step→Interface, Step→Constraint
  | "DEPENDS_ON"        // Scenario A requires Scenario B
  | "SHARES_STATE_WITH" // Two scenarios modify same entity
  | "CONTRADICTS"       // Conflicting constraints on shared entity
  | "REFINES"           // Detailed scenario refines higher-level one
  | "TRIGGERS"          // One behavior triggers another
  | "TESTS"             // Scenario links to code
  | "TRACES_TO";        // Full traceability: intent→feature→scenario→code

export interface FeatureNode {
  readonly id: string;
  readonly type: "feature";
  readonly name: string;
  readonly description?: string;
  readonly tags?: readonly string[];
}

export interface ScenarioNode {
  readonly id: string;
  readonly type: "scenario";
  readonly name: string;
  readonly featureId: string;
  readonly tags?: readonly string[];
  readonly isOutline?: boolean;
}

export interface StepNode {
  readonly id: string;
  readonly type: "step";
  readonly keyword: "Given" | "When" | "Then" | "And" | "But";
  readonly text: string;
  readonly scenarioId: string;
}

export interface EntityNode {
  readonly id: string;
  readonly type: "entity";
  readonly name: string;
  readonly references: readonly string[];
}

export interface ConstraintNode {
  readonly id: string;
  readonly type: "constraint";
  readonly name: string;
  readonly rule: string;
  readonly appliesTo: readonly string[];
}

export interface InterfaceNode {
  readonly id: string;
  readonly type: "interface";
  readonly name: string;
  readonly method?: string;
  readonly path?: string;
}

export type SpecNode =
  | FeatureNode
  | ScenarioNode
  | StepNode
  | EntityNode
  | ConstraintNode
  | InterfaceNode;

export interface GraphEdge {
  readonly id: string;
  readonly type: EdgeType;
  readonly source: string;
  readonly target: string;
  readonly metadata?: Record<string, unknown>;
}

export interface SpecFragment {
  readonly schema_version: number;
  readonly amble_version: string;
  readonly feature: string;
  readonly nodes: readonly SpecNode[];
  readonly edges: readonly GraphEdge[];
  readonly cross_refs?: readonly GraphEdge[];
  readonly gherkinSource?: string;
}
