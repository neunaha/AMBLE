/**
 * Extension interfaces — defined in Phase 1 to prevent Phase 5 rework.
 * These are pure types with zero runtime cost.
 */

// Spec Graph data model
export type {
  NodeType,
  EdgeType,
  FeatureNode,
  ScenarioNode,
  StepNode,
  EntityNode,
  ConstraintNode,
  InterfaceNode,
  SpecNode,
  GraphEdge,
  SpecFragment,
} from "./spec-types.js";

// Generation context (SIE fills learnedPatterns in Phase 5)
export type {
  GenerationContext,
  LearnedPattern,
  DomainTemplate,
} from "./generation-context.js";

// LLM Gateway (centralized AI access)
export type {
  LLMProvider,
  LLMMessage,
  LLMUsage,
  LLMResponse,
  LLMCostEstimate,
  LLMGatewayOptions,
  LLMGateway,
} from "./llm-gateway.js";

// Validation pipeline (SNF, SACI register here)
export type {
  ValidationSeverity,
  ValidationResult,
  Validator,
  ValidationPipeline,
} from "./validation-pipeline.js";

// Plugin registry (verification, template, graph plugins)
export type {
  PluginType,
  Plugin,
  PluginRegistry,
} from "./plugin-registry.js";

// SpecGraph query API (core/graph/ implements; core/saci/ + core/snf/ consume)
export type {
  GraphQueryResult,
  ImpactResult,
  ContradictionResult,
  SpecGraph,
  SpecGraphBuilder,
} from "./spec-graph.js";
