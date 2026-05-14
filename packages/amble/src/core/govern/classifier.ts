/**
 * GovernanceClassifier — classifies SpecFragments into risk tiers.
 *
 * PURPOSE:
 *   Before code is written for a feature, AMBLE assigns it a risk tier.
 *   This tier drives review intensity (Phase 4), validation strictness,
 *   and is surfaced as a badge in the visualizer (Phase 2).
 *
 * HOW IT WORKS:
 *   1. Extract all text from the SpecFragment (feature name, scenario names,
 *      step text, entity names, constraint rules, tags, interface paths).
 *   2. Lowercase the text corpus.
 *   3. Check TIER_RULES from Critical → Important → Standard → Routine.
 *   4. Return the first tier with any keyword match.
 *   5. Confidence = (matched keywords / tier keywords * 10), capped at 1.0.
 *      Higher confidence = more signal from the text corpus.
 *
 * OFFLINE:
 *   Purely rule-based. No LLM call, no network, no side effects.
 *   Safe to call synchronously from any context.
 *
 * LIMITATIONS:
 *   - Keyword matching can produce false positives (e.g. "balance" in
 *     "work-life balance" → Critical). Phase 4 will add an LLM second-pass
 *     for ambiguous cases (confidence < 0.3).
 *   - Does not understand domain context — "token" might mean auth token
 *     or a UI design token. Caller should review low-confidence results.
 *
 * WIRING:
 *   - Called from `spec generate` write path after AtomicWriter succeeds.
 *   - Result persisted to specs/.amble/classifications.json (computed index).
 *   - Result surfaced in `amble classify` CLI and visualizer tier badges.
 */

import type { SpecFragment } from "../interfaces/index.js";
import { TIER_RULES, TIER_ORDER, type RiskTier } from "./rules.js";
import { logger } from "../../utils/logger.js";

const MODULE = "govern/classifier";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Full classification result for a single feature */
export interface ClassificationResult {
  /** The assigned risk tier */
  readonly tier: RiskTier;
  /**
   * Human-readable reasons that triggered this tier.
   * Each entry corresponds to a TierRule.reason that had keyword matches.
   * Example: ["payment or financial transaction", "access control or privilege management"]
   */
  readonly reasons: readonly string[];
  /**
   * Deduplicated list of keywords from the winning tier that were found in the text corpus.
   * Useful for explaining WHY the tier was assigned and for debugging false positives.
   */
  readonly matchedKeywords: readonly string[];
  /**
   * Confidence score 0–1.
   * < 0.2: only 1-2 keywords matched — may be a false positive, review manually.
   * 0.2–0.6: moderate confidence.
   * > 0.6: strong signal — high confidence in tier assignment.
   */
  readonly confidence: number;
  /** Feature name this classification applies to */
  readonly featureName: string;
  /** ISO 8601 timestamp of when classification ran */
  readonly classifiedAt: string;
}

/** On-disk format for the full project classifications index */
export interface ClassificationsIndex {
  readonly schema_version: 1;
  /** ISO 8601 timestamp of when the index was last written */
  readonly generatedAt: string;
  /** Map of featureName → ClassificationResult */
  readonly classifications: Record<string, ClassificationResult>;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Extract all searchable text from a SpecFragment into a single lowercase string.
 *
 * Includes: feature slug name, feature node name + description + tags,
 * scenario names + tags, step text, entity names, constraint names + rules,
 * interface names + paths.
 *
 * WHY a flat string: keyword matching with includes() on a single string is
 * faster than iterating nodes for each keyword, and the corpus is small (<10KB
 * for a typical feature).
 */
function extractTextCorpus(fragment: SpecFragment): string {
  const parts: string[] = [
    fragment.feature, // the feature slug (e.g. "user-authentication")
  ];

  for (const node of fragment.nodes) {
    switch (node.type) {
      case "feature":
        parts.push(node.name);
        if (node.description) parts.push(node.description);
        if (node.tags) parts.push(...node.tags);
        break;

      case "scenario":
        parts.push(node.name);
        if (node.tags) parts.push(...node.tags);
        break;

      case "step":
        // Step text is the richest signal source — full natural language
        parts.push(node.text);
        break;

      case "entity":
        parts.push(node.name);
        break;

      case "constraint":
        // Constraint rule text often contains modal verbs and domain terms
        parts.push(node.name, node.rule);
        break;

      case "interface":
        // API path can hint at domain (e.g. "/payments/", "/auth/token")
        parts.push(node.name);
        if (node.path) parts.push(node.path);
        if (node.method) parts.push(node.method);
        break;
    }
  }

  return parts.join(" ").toLowerCase();
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Minimum confidence required to accept a tier assignment.
 *
 * If the matched confidence for a tier is below this threshold, the classifier
 * continues to the next lower tier. This prevents a single generic keyword match
 * from elevating a feature to Critical/Important incorrectly.
 *
 * Rationale: with the multi-word phrase rules, any genuine match should produce
 * at least 0.1 confidence (1 phrase out of ~20 in the tier). If confidence is
 * below 0.08, the match is almost certainly a coincidental substring hit.
 */
const MIN_CONFIDENCE_TO_ACCEPT: Partial<Record<RiskTier, number>> = {
  Critical: 0.08,   // at least 1 specific phrase must match solidly
  Important: 0.05,  // slightly more lenient — Important has fewer keywords
};

/**
 * Classify a single SpecFragment into a risk tier.
 *
 * Checks tiers in order: Critical → Important → Standard → Routine.
 * Accepts the first tier where:
 *   (a) at least one keyword matches, AND
 *   (b) confidence >= MIN_CONFIDENCE_TO_ACCEPT for that tier.
 * If a tier has matches but confidence is too low, continues to the next tier.
 * Falls back to "Standard" with confidence=0 if no tier meets the threshold.
 *
 * @param fragment - The feature fragment to classify
 * @returns Full classification result including tier, reasons, keywords, confidence
 */
export function classifyFragment(fragment: SpecFragment): ClassificationResult {
  const corpus = extractTextCorpus(fragment);

  logger.debug(MODULE, `Classifying "${fragment.feature}"`, {
    corpusLength: corpus.length,
    nodeCount: fragment.nodes.length,
  });

  for (const tier of TIER_ORDER) {
    const rules = TIER_RULES[tier];
    const matchedKeywords: string[] = [];
    const matchedReasons: string[] = [];
    let totalKeywords = 0;

    for (const rule of rules) {
      totalKeywords += rule.keywords.length;
      // Find all keywords from this rule that appear in the corpus
      const hits = rule.keywords.filter((kw) => corpus.includes(kw));

      if (hits.length > 0) {
        matchedKeywords.push(...hits);
        matchedReasons.push(rule.reason);
        logger.verbose(MODULE, `Tier ${tier} rule hit: ${rule.reason}`, {
          feature: fragment.feature,
          keywords: hits,
        });
      }
    }

    if (matchedKeywords.length > 0) {
      // Confidence: ratio of matched keywords to 10% of total tier keywords.
      const confidence = Math.min(
        matchedKeywords.length / Math.max(totalKeywords * 0.1, 1),
        1.0,
      );

      // Apply minimum confidence gate for Critical and Important tiers.
      // If too low, this is likely a false positive — try the next tier.
      const minConf = MIN_CONFIDENCE_TO_ACCEPT[tier] ?? 0;
      if (confidence < minConf) {
        logger.debug(MODULE, `Tier ${tier} matched but confidence too low — skipping`, {
          feature: fragment.feature,
          confidence: Number(confidence.toFixed(3)),
          minRequired: minConf,
          keywords: matchedKeywords,
        });
        continue; // try next tier
      }

      const uniqueKeywords = [...new Set(matchedKeywords)];

      logger.debug(MODULE, `Classified "${fragment.feature}" as ${tier}`, {
        confidence: Number(confidence.toFixed(2)),
        reasons: matchedReasons,
        topKeywords: uniqueKeywords.slice(0, 5),
      });

      return {
        tier,
        reasons: matchedReasons,
        matchedKeywords: uniqueKeywords,
        confidence,
        featureName: fragment.feature,
        classifiedAt: new Date().toISOString(),
      };
    }
  }

  // No tier keywords matched (or all fell below confidence floor) — default to Standard
  logger.debug(MODULE, `No tier met threshold for "${fragment.feature}" — defaulting to Standard`);

  return {
    tier: "Standard",
    reasons: ["no specific risk keywords detected — defaulted to Standard"],
    matchedKeywords: [],
    confidence: 0,
    featureName: fragment.feature,
    classifiedAt: new Date().toISOString(),
  };
}

/**
 * Classify multiple fragments and return a map of featureName → ClassificationResult.
 *
 * Calls classifyFragment() for each fragment independently (no cross-feature analysis).
 * Order of iteration matches the input array order.
 *
 * @param fragments - Array of SpecFragments to classify
 * @returns ReadonlyMap for immutable downstream consumption
 */
export function classifyAll(
  fragments: readonly SpecFragment[],
): ReadonlyMap<string, ClassificationResult> {
  const results = new Map<string, ClassificationResult>();

  for (const fragment of fragments) {
    results.set(fragment.feature, classifyFragment(fragment));
  }

  // Log summary breakdown for observability
  const counts = {
    critical: 0, important: 0, standard: 0, routine: 0,
  };
  for (const r of results.values()) {
    counts[r.tier.toLowerCase() as keyof typeof counts]++;
  }

  logger.debug(MODULE, `Classified ${results.size} features`, counts);

  // Sanity check: if > 60% of features land in Critical, the rules are likely
  // too broad for this project's domain vocabulary.
  // This is the "trading platform false-positive" pattern — auth/payment terms
  // appear as domain vocabulary in every feature, not as risk signals.
  // Fix: tighten keyword rules or add project-local overrides in .amble/govern-rules.yaml
  if (results.size >= 5) {
    const criticalRatio = counts.critical / results.size;
    if (criticalRatio > 0.6) {
      logger.warn(
        MODULE,
        `Over-classification detected: ${counts.critical}/${results.size} features (${Math.round(criticalRatio * 100)}%) classified as Critical. ` +
        `This usually means domain vocabulary (e.g. "auth", "transaction") is triggering Critical rules in non-auth/payment features. ` +
        `Review keyword rules in core/govern/rules.ts or add project-local overrides.`,
        { criticalRatio: Number(criticalRatio.toFixed(2)), total: results.size },
      );
    }
  }

  return results;
}
