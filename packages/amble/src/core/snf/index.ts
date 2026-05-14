/**
 * core/snf — Specification Normal Form barrel export.
 *
 * Provides spec quality checking and scoring for SpecFragments.
 * Used by: CLI (amble spec validate), spec generate write path, visualizer.
 *
 * Public surface:
 *   checkSNF(fragment)           → SNFCheckResult (violations + counts)
 *   validateSNF(fragment)        → ValidationResult[] (for ValidationPipeline)
 *   computeSNFScore(checkResult) → SNFScore (0-100 with grade)
 *   getSuggestion(type)          → SNFSuggestion (guidance + example)
 *   SNFViolationType             → "1SNF" | "2SNF" | "3SNF" | "BCSF"
 */

export type { SNFViolationType, SNFViolation, SNFCheckResult } from "./checker.js";
export { checkSNF, validateSNF, toValidationResults } from "./checker.js";

export type { SNFScore, SNFGrade } from "./scorer.js";
export { computeSNFScore } from "./scorer.js";

export type { SNFSuggestion } from "./suggestions.js";
export { getSuggestion, SNF_SUGGESTIONS } from "./suggestions.js";
