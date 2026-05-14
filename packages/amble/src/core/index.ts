/**
 * AMBLE Core — Agent-Model-Based Lifecycle Engineering
 *
 * Public API for the AMBLE specification engine.
 * All modules are re-exported from here for external consumers.
 */

// Extension interfaces (Phase 1)
export * from "./interfaces/index.js";

// Config (Phase 1)
export { AmbleConfigSchema, loadConfig, getDefaultConfig } from "./config/index.js";
export type { AmbleConfig, BudgetConfig } from "./config/index.js";

// LLM Gateway (Phase 1)
export { createGateway } from "./llm/index.js";

// Spec Generator (Phase 1)
export { generateSpec, buildPrompt } from "./generate/index.js";
export type { GenerateResult, GenerateSuccess, GenerateError } from "./generate/index.js";

// SACI engine (Phase 2)
export { createChangeSet, createConsistencyChecker, createAtomicWriter } from "./saci/index.js";
export type {
  ChangeSet,
  ConsistencyChecker,
  ConsistencyRule,
  AtomicWriter,
  AtomicWriteResult,
  AtomicWriteSuccess,
  AtomicWriteError,
} from "./saci/index.js";

// Graph engine + storage (Phase 2 — consumed by @amble/mcp in Phase 4)
export { createSpecGraphBuilder } from "./graph/index.js";
export { detectGraphContradictions } from "./graph/contradiction.js";
export { readFragment } from "../storage/fragment-reader.js";
export { readIndex } from "../storage/index-writer.js";
export { readFeatureList } from "../storage/file-writer.js";
