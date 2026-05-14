/**
 * SNF Checker — Specification Normal Form violation detector.
 *
 * PURPOSE:
 *   Just as database normalization (1NF-BCNF) ensures relational integrity,
 *   Specification Normal Forms ensure spec quality. Each normal form is a
 *   formal property a well-written spec should satisfy.
 *
 * NORMAL FORMS (implemented here):
 *
 *   1SNF — First Specification Normal Form: Atomic behaviors.
 *     Each scenario tests EXACTLY ONE behavior. Violation: a scenario that
 *     tests multiple "When" conditions (multiple distinct actions in one test).
 *     Symptom: scenario name contains " and " connecting behaviors, OR the
 *     step list has >1 explicit "When" keyword.
 *     Confidence: HIGH — directly detectable from AST.
 *
 *   2SNF — Second Specification Normal Form: Domain coherence.
 *     A scenario should not mix entities from unrelated domains (e.g. payment
 *     terms AND authentication terms in the same scenario).
 *     Symptom: step text contains keywords from two or more distinct domains.
 *     Confidence: MEDIUM — heuristic; false positives possible in cross-cutting features.
 *     NOTE: Flagged as "best-effort" in violation output.
 *
 *   3SNF — Third Specification Normal Form: Rule isolation.
 *     Given preconditions should describe STATE, not encode business RULES.
 *     Business rules belong in ConstraintNodes, not in "Given" step text.
 *     Symptom: Given step text contains modal verbs (must, should, shall, cannot, only if).
 *     Confidence: MEDIUM — heuristic; legitimate use of modals in Given is rare but possible.
 *     NOTE: Flagged as "best-effort" in violation output.
 *
 *   BCSF — Boyce-Codd Specification Form: Full traceability.
 *     Every scenario with Then assertions must have at least one ConstraintNode
 *     that explicitly covers it (via constraint.appliesTo). A scenario without
 *     a backing constraint has undeclared business rules living only in test prose.
 *     Confidence: HIGH — directly detectable from fragment structure (appliesTo).
 *
 * IMPLEMENTS:
 *   The Validator interface from core/interfaces/validation-pipeline.ts.
 *   This allows the SNF checker to plug into the ValidationPipeline
 *   and run during AtomicWriter pre-commit validation.
 *
 * WIRING:
 *   - ConsistencyChecker calls SNF checker as a post-graph-build validation step.
 *   - CLI: amble spec validate --feature <name> --all
 *   - Visualizer: SNF score shown in right panel per feature.
 *
 * LIMITATIONS:
 *   2SNF and 3SNF are intentionally best-effort. They are flagged with
 *   severity "warning" rather than "error" so they don't block writes.
 *   1SNF and BCSF violations with severity "error" DO block writes.
 */

import type { SpecFragment, StepNode } from "../interfaces/index.js";
import type { ValidationResult } from "../interfaces/index.js";
import { logger } from "../../utils/logger.js";

const MODULE = "snf/checker";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Which normal form was violated */
export type SNFViolationType = "1SNF" | "2SNF" | "3SNF" | "BCSF";

/** A single SNF violation found in a SpecFragment */
export interface SNFViolation {
  /** Which normal form was violated */
  readonly type: SNFViolationType;
  /** ID of the node that violates (scenario or step node) */
  readonly nodeId: string;
  /** Node type for context */
  readonly nodeType: string;
  /** Feature this violation belongs to */
  readonly featureName: string;
  /**
   * True if this is a definitive violation (1SNF, BCSF).
   * False if this is a best-effort heuristic (2SNF, 3SNF).
   */
  readonly definitive: boolean;
  /** Machine-readable violation message */
  readonly message: string;
  /** Actionable suggestion for the developer */
  readonly suggestion: string;
}

// ---------------------------------------------------------------------------
// Internal keyword sets for 2SNF domain mixing detection
// ---------------------------------------------------------------------------

/** Domain keyword sets for 2SNF cross-domain detection.
 *  A scenario is flagged if its step text contains keywords from 2+ separate domains.
 */
const DOMAIN_KEYWORDS: Record<string, readonly string[]> = {
  authentication: [
    "login", "logout", "password", "credential", "token", "session",
    "authenticate", "sign in", "sign out", "oauth",
  ],
  payment: [
    "payment", "charge", "billing", "invoice", "refund", "checkout",
    "transaction", "stripe", "subscription",
  ],
  notification: [
    "email", "sms", "push notification", "alert", "notify",
    "subscribe", "unsubscribe",
  ],
  reporting: [
    "report", "analytics", "dashboard", "metric", "chart", "statistics",
  ],
};

/** Modal verbs that indicate a business rule embedded in a Given step (3SNF) */
const MODAL_VERBS = [
  "must", "must not", "should", "should not", "shall", "shall not",
  "cannot", "can only", "only if", "required to", "must be",
];

// ---------------------------------------------------------------------------
// 1SNF: Atomic behavior check
// ---------------------------------------------------------------------------

/**
 * Check 1SNF: each scenario should have at most one explicit "When" keyword step.
 *
 * Multiple "When" steps indicate the scenario is testing multiple independent
 * user actions in sequence, which makes the failure diagnosis ambiguous.
 * "And"/"But" are not counted — they are continuations of the same action.
 *
 * Also checks: scenario name contains " and " connecting two distinct verb phrases
 * (heuristic for packed behaviors in the name).
 */
function check1SNF(fragment: SpecFragment): SNFViolation[] {
  const violations: SNFViolation[] = [];

  // Group step nodes by scenario
  const stepsByScenario = new Map<string, StepNode[]>();
  for (const node of fragment.nodes) {
    if (node.type === "step") {
      const existing = stepsByScenario.get(node.scenarioId) ?? [];
      existing.push(node);
      stepsByScenario.set(node.scenarioId, existing);
    }
  }

  for (const node of fragment.nodes) {
    if (node.type !== "scenario") continue;

    const steps = stepsByScenario.get(node.id) ?? [];

    // Count explicit "When" keyword steps (not "And"/"But")
    const whenCount = steps.filter((s) => s.keyword === "When").length;

    if (whenCount > 1) {
      violations.push({
        type: "1SNF",
        nodeId: node.id,
        nodeType: "scenario",
        featureName: fragment.feature,
        definitive: true,
        message: `Scenario "${node.name}" has ${whenCount} "When" steps — tests multiple behaviors in one scenario.`,
        suggestion: `Split into ${whenCount} separate scenarios, one per "When" action. Each scenario should test one user action and one expected outcome.`,
      });
      logger.verbose(MODULE, `1SNF violation: multiple When steps`, {
        scenario: node.name,
        whenCount,
      });
    }

    // Heuristic: scenario name contains " and " between verb phrases
    // (e.g. "User logs in and views dashboard" = two behaviors)
    const nameLower = node.name.toLowerCase();
    const andIndex = nameLower.indexOf(" and ");
    if (andIndex !== -1 && whenCount <= 1) {
      // Only flag if the part after "and" looks like a verb phrase (starts with verb-like word)
      const afterAnd = nameLower.slice(andIndex + 5).trim();
      const startsWithVerb = /^(can |cannot |is |are |has |have |sees |view|get|creat|updat|delet|submit|receiv|send|check|verify|confirm|navigate|access)/.test(afterAnd);

      if (startsWithVerb) {
        violations.push({
          type: "1SNF",
          nodeId: node.id,
          nodeType: "scenario",
          featureName: fragment.feature,
          definitive: false, // heuristic
          message: `Scenario name "${node.name}" suggests multiple behaviors (contains " and " between actions).`,
          suggestion: `Consider splitting: one scenario for the first behavior, one for the second.`,
        });
        logger.verbose(MODULE, `1SNF name heuristic: "and" in scenario name`, {
          scenario: node.name,
        });
      }
    }
  }

  return violations;
}

// ---------------------------------------------------------------------------
// 2SNF: Domain coherence check (best-effort heuristic)
// ---------------------------------------------------------------------------

/**
 * Check 2SNF: scenarios should not mix entities from unrelated domains.
 *
 * This is a best-effort check. A scenario that uses payment keywords AND
 * authentication keywords is likely a cross-cutting feature (e.g. "user logs in
 * to pay") — sometimes intentional, sometimes an SNF violation.
 *
 * We flag it as a WARNING (not error) so it surfaces for review without blocking.
 */
function check2SNF(fragment: SpecFragment): SNFViolation[] {
  const violations: SNFViolation[] = [];

  // Group step text by scenario
  const textByScenario = new Map<string, string>();
  for (const node of fragment.nodes) {
    if (node.type === "step") {
      const existing = textByScenario.get(node.scenarioId) ?? "";
      textByScenario.set(node.scenarioId, `${existing} ${node.text}`.toLowerCase());
    }
  }

  for (const node of fragment.nodes) {
    if (node.type !== "scenario") continue;

    const text = textByScenario.get(node.id) ?? "";
    const matchedDomains: string[] = [];

    for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
      const hits = keywords.filter((kw) => text.includes(kw));
      if (hits.length > 0) {
        matchedDomains.push(domain);
      }
    }

    // Flag if 2+ distinct domains are found in one scenario
    if (matchedDomains.length >= 2) {
      violations.push({
        type: "2SNF",
        nodeId: node.id,
        nodeType: "scenario",
        featureName: fragment.feature,
        definitive: false, // best-effort heuristic
        message: `Scenario "${node.name}" mixes domain concerns: ${matchedDomains.join(", ")}.`,
        suggestion: `If this scenario tests a cross-cutting flow, add a @cross-domain tag to acknowledge it. Otherwise split: one scenario per domain concern.`,
      });
      logger.verbose(MODULE, `2SNF heuristic: mixed domains`, {
        scenario: node.name,
        domains: matchedDomains,
      });
    }
  }

  return violations;
}

// ---------------------------------------------------------------------------
// 3SNF: Rule isolation check (best-effort heuristic)
// ---------------------------------------------------------------------------

/**
 * Check 3SNF: Given steps should describe state, not embed business rules.
 *
 * Business rules belong in ConstraintNodes (e.g. "balance must be positive").
 * When a Given step says "Given the user must have verified their email", that
 * rule is embedded in the precondition instead of being a formal constraint.
 *
 * Heuristic: Given steps containing modal verbs (must, should, shall, cannot)
 * likely embed a business rule that belongs in a constraint.
 *
 * Best-effort — some modals in Given are legitimate (e.g. "the system should be online").
 */
function check3SNF(fragment: SpecFragment): SNFViolation[] {
  const violations: SNFViolation[] = [];

  for (const node of fragment.nodes) {
    if (node.type !== "step") continue;
    if (node.keyword !== "Given") continue;

    const textLower = node.text.toLowerCase();
    const hitModals = MODAL_VERBS.filter((modal) => textLower.includes(modal));

    if (hitModals.length > 0) {
      violations.push({
        type: "3SNF",
        nodeId: node.id,
        nodeType: "step",
        featureName: fragment.feature,
        definitive: false, // best-effort heuristic
        message: `Given step "${node.text}" contains modal verbs (${hitModals.join(", ")}) suggesting an embedded business rule.`,
        suggestion: `Extract the business rule into a ConstraintNode and assert it via a Then step assertion instead. The Given step should describe observable state. Example: instead of "Given the user must have a verified email", create a constraint "email_verified_required" and verify it in a Then step.`,
      });
      logger.verbose(MODULE, `3SNF heuristic: modal in Given step`, {
        step: node.text,
        modals: hitModals,
      });
    }
  }

  return violations;
}

// ---------------------------------------------------------------------------
// BCSF: Full traceability check
// ---------------------------------------------------------------------------

/**
 * Check BCSF: every scenario with Then assertions must have at least one declared
 * ConstraintNode that explicitly covers it (via constraint.appliesTo).
 *
 * A scenario without a backing constraint is an undeclared business rule — the
 * expected outcomes exist only in test prose, not in a formal constraint declaration.
 *
 * HOW IT WORKS:
 * 1. Build a set of scenario IDs that are explicitly covered by at least one
 *    ConstraintNode (via constraint.appliesTo).
 * 2. For each scenario with Then steps, check if its ID is in that covered set.
 * 3. If not covered → BCSF violation.
 *
 * WHY constraint.appliesTo instead of REFERENCES edges:
 *   The previous implementation checked for REFERENCES edges from Then steps to
 *   ConstraintNodes. This relied on the edge-builder creating those edges via
 *   exact text matching (step.text === constraint.rule). In practice:
 *     - Constraints are written as declarative rules ("balance must not go negative")
 *     - Then steps are written as observable outcomes ("the account balance is unchanged")
 *     - Exact text match almost never fires for AI-generated specs
 *     - Result: 0 REFERENCES edges → all features scored 0/100 on BCSF (false positive)
 *
 *   Using constraint.appliesTo directly is both more robust and semantically correct:
 *   the constraint author explicitly declared "this rule governs this scenario" —
 *   that declaration IS the traceability we require.
 *
 * NOTE: REFERENCES edges (step→constraint) are still generated by edge-builder
 * (now using appliesTo-based matching) and remain useful for graph visualization
 * and impact analysis. BCSF check uses the source-of-truth (appliesTo), not the
 * derived edge, to avoid a fragile dependency on edge generation timing.
 *
 * NOTE: We flag the SCENARIO because the fix is to add/assign a ConstraintNode
 * for the scenario, not to fix individual Then steps.
 */
function checkBCSF(fragment: SpecFragment): SNFViolation[] {
  const violations: SNFViolation[] = [];

  // Build set of scenario IDs covered by at least one ConstraintNode.
  // constraint.appliesTo is the authoritative declaration of coverage.
  const coveredScenarioIds = new Set<string>();
  for (const node of fragment.nodes) {
    if (node.type === "constraint") {
      for (const scenarioId of node.appliesTo) {
        coveredScenarioIds.add(scenarioId);
      }
    }
  }

  // Identify which scenarios have Then-phase steps.
  // A step is "Then-phase" if keyword === "Then", or keyword === "And"/"But"
  // and the most recent explicit keyword in this scenario was "Then".
  const stepNodes = fragment.nodes.filter((n): n is StepNode => n.type === "step");

  const scenariosWithThenSteps = new Set<string>();
  const lastExplicitKeyword = new Map<string, string>(); // scenarioId → last kw

  for (const step of stepNodes) {
    if (step.keyword === "Given" || step.keyword === "When") {
      lastExplicitKeyword.set(step.scenarioId, step.keyword);
    } else if (step.keyword === "Then") {
      lastExplicitKeyword.set(step.scenarioId, "Then");
      scenariosWithThenSteps.add(step.scenarioId);
    } else if (step.keyword === "And" || step.keyword === "But") {
      if (lastExplicitKeyword.get(step.scenarioId) === "Then") {
        scenariosWithThenSteps.add(step.scenarioId);
      }
    }
  }

  // Flag scenarios that have Then assertions but no covering ConstraintNode.
  for (const node of fragment.nodes) {
    if (node.type !== "scenario") continue;
    if (!scenariosWithThenSteps.has(node.id)) continue; // no Then steps — not a BCSF concern

    if (!coveredScenarioIds.has(node.id)) {
      violations.push({
        type: "BCSF",
        nodeId: node.id,
        nodeType: "scenario",
        featureName: fragment.feature,
        definitive: true,
        message: `Scenario "${node.name}" has Then assertions but no declared ConstraintNode covers it. Assertions are undeclared business rules.`,
        suggestion: `Create a ConstraintNode that references the Given step preconditions and add this scenario's ID to its appliesTo list. Example: { name: "balance_non_negative", rule: "Account balance must not go negative", appliesTo: ["${node.id}"] }.`,
      });
      logger.verbose(MODULE, `BCSF violation: no constraint covers scenario`, {
        scenario: node.name,
        scenarioId: node.id,
      });
    }
  }

  return violations;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** All SNF violations found in a fragment, grouped by normal form */
export interface SNFCheckResult {
  /** Feature name this result applies to */
  readonly featureName: string;
  /** All violations found, across all four normal forms */
  readonly violations: readonly SNFViolation[];
  /** True if any definitive (non-heuristic) violations were found */
  readonly hasDefinitiveViolations: boolean;
  /** Summary counts per normal form */
  readonly counts: {
    readonly snf1: number;
    readonly snf2: number;
    readonly snf3: number;
    readonly bcsf: number;
  };
}

/**
 * Run all four SNF checks on a single SpecFragment.
 *
 * @param fragment - The feature fragment to check
 * @returns SNFCheckResult with all violations and summary counts
 */
export function checkSNF(fragment: SpecFragment): SNFCheckResult {
  logger.debug(MODULE, `Running SNF checks on "${fragment.feature}"`, {
    nodes: fragment.nodes.length,
    edges: fragment.edges.length,
  });

  const v1 = check1SNF(fragment);
  const v2 = check2SNF(fragment);
  const v3 = check3SNF(fragment);
  const vB = checkBCSF(fragment);

  const violations = [...v1, ...v2, ...v3, ...vB];
  const hasDefinitiveViolations = violations.some((v) => v.definitive);

  const result: SNFCheckResult = {
    featureName: fragment.feature,
    violations,
    hasDefinitiveViolations,
    counts: {
      snf1: v1.length,
      snf2: v2.length,
      snf3: v3.length,
      bcsf: vB.length,
    },
  };

  logger.debug(MODULE, `SNF check complete for "${fragment.feature}"`, {
    total: violations.length,
    definitive: violations.filter((v) => v.definitive).length,
    counts: result.counts,
  });

  return result;
}

/**
 * Convert SNFCheckResult violations to the standard ValidationResult format.
 * This allows SNF results to flow through the ValidationPipeline interface.
 *
 * Severity mapping:
 * - 1SNF definitive, BCSF → "error" (blocks writes)
 * - 1SNF heuristic, 2SNF, 3SNF → "warning" (surfaces for review, doesn't block)
 */
export function toValidationResults(result: SNFCheckResult): readonly ValidationResult[] {
  return result.violations.map((v): ValidationResult => ({
    valid: false,
    severity: v.definitive && (v.type === "1SNF" || v.type === "BCSF") ? "error" : "warning",
    message: v.message,
    source: `SNF/${v.type}`,
    nodeId: v.nodeId,
    suggestion: v.suggestion,
  }));
}

/**
 * Run SNF checks on a fragment and return standard ValidationResults.
 * Convenience wrapper for use in ValidationPipeline.
 */
export function validateSNF(fragment: SpecFragment): readonly ValidationResult[] {
  return toValidationResults(checkSNF(fragment));
}
