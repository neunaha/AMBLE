/**
 * core/govern — Governance Classifier barrel export.
 *
 * Provides risk-tier classification for SpecFragments.
 * Used by: CLI (amble classify), spec generate write path, Phase 4 review engine.
 *
 * Public surface:
 *   classifyFragment(fragment)     → ClassificationResult
 *   classifyAll(fragments)         → ReadonlyMap<featureName, ClassificationResult>
 *   RiskTier                       → "Critical" | "Important" | "Standard" | "Routine"
 *   TIER_RULES, TIER_ORDER         → configurable rule tables
 *   isHigherRisk(tierA, tierB)     → boolean
 */

export type { RiskTier, TierRule } from "./rules.js";
export { TIER_RULES, TIER_ORDER, isHigherRisk } from "./rules.js";

export type { ClassificationResult, ClassificationsIndex } from "./classifier.js";
export { classifyFragment, classifyAll, classifyFeature } from "./classifier.js";
