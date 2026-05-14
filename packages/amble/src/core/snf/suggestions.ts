/**
 * SNF Suggestions — actionable improvement messages by violation type.
 *
 * PURPOSE:
 *   Each SNF violation comes with a specific suggestion embedded in the violation
 *   object. This module provides higher-level guidance: general patterns and
 *   refactoring recipes that apply across all violations of a given type.
 *
 * USED BY:
 *   - `amble spec validate` CLI output (summary section)
 *   - Future: IDE hints / visualizer tooltips
 */

import type { SNFViolationType } from "./checker.js";

/** A suggestion entry with title and detailed guidance */
export interface SNFSuggestion {
  readonly violationType: SNFViolationType;
  readonly title: string;
  /** Multi-line guidance on how to fix the class of violation */
  readonly guidance: string;
  /** A quick example of a violating scenario name and a fixed version */
  readonly example?: {
    readonly before: string;
    readonly after: string;
  };
}

/** General improvement guidance per normal form */
export const SNF_SUGGESTIONS: Readonly<Record<SNFViolationType, SNFSuggestion>> = {
  "1SNF": {
    violationType: "1SNF",
    title: "Split scenarios into single-behavior tests",
    guidance: [
      "Each scenario should test exactly one user action and one expected outcome.",
      "If your scenario has two 'When' steps, it is testing two independent behaviors.",
      "Split them: Scenario A covers the first When+Then, Scenario B covers the second.",
      "Benefits: clearer failure diagnosis, smaller diffs, easier maintenance.",
    ].join("\n"),
    example: {
      before: "Scenario: User logs in and views their dashboard",
      after:
        "Scenario: User logs in successfully\nScenario: Authenticated user views their dashboard",
    },
  },

  "2SNF": {
    violationType: "2SNF",
    title: "Keep scenarios within a single domain",
    guidance: [
      "A scenario should reference entities from one domain (auth, payment, reporting, etc.).",
      "If your scenario mixes payment terms with authentication terms, ask: is this a",
      "legitimate cross-cutting flow (e.g. 'checkout requires authentication'), or two",
      "separate behaviors accidentally combined?",
      "For genuine cross-cutting flows: add the @cross-domain tag to suppress this warning.",
      "For accidental mixing: separate the auth precondition into a reusable Background step.",
    ].join("\n"),
    example: {
      before: "Scenario: User authenticates and processes payment",
      after:
        "Background: Given the user is authenticated\nScenario: User processes payment",
    },
  },

  "3SNF": {
    violationType: "3SNF",
    title: "Move business rules from Given steps to Constraints",
    guidance: [
      "Given steps should describe observable system STATE, not impose business RULES.",
      "If a Given step says 'Given the user must have a verified email', that 'must' is",
      "a business rule. It belongs in a ConstraintNode, not in a precondition.",
      "Create a constraint: 'email_verification_required: user email must be verified before...'",
      "Then your Given step becomes: 'Given the user has a verified email address'.",
      "Benefits: constraints are queryable, reusable, and surfaced in impact analysis.",
    ].join("\n"),
    example: {
      before: "Given the account balance must be greater than zero",
      after:
        "Given the account has a positive balance\n# Constraint: balance_positive_required: account balance must be > 0",
    },
  },

  BCSF: {
    violationType: "BCSF",
    title: "Trace Then assertions to ConstraintNodes",
    guidance: [
      "Every 'Then' assertion is a claim about expected system behavior.",
      "That claim is a business rule. AMBLE tracks business rules as ConstraintNodes.",
      "If a Then step has no backing constraint, the rule lives in test prose only —",
      "invisible to impact analysis and the governance classifier.",
      "Fix: run 'amble spec generate' with the feature's existing .feature file to",
      "auto-extract constraints, OR manually add a ConstraintNode with the rule text",
      "and re-run 'amble graph rebuild' to wire the REFERENCES edge.",
    ].join("\n"),
    example: {
      before: "Then the order total should equal the sum of all line items",
      after:
        "# Constraint: order_total_accuracy: order total must equal sum of line item prices\nThen the order total should equal the sum of all line items",
    },
  },
};

/**
 * Get the suggestion guidance for a specific violation type.
 * Returns undefined if the type is unknown (future-proofing).
 */
export function getSuggestion(type: SNFViolationType): SNFSuggestion {
  return SNF_SUGGESTIONS[type];
}
