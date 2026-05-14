/**
 * Constraint Extractor — detects business rules and constraints from step text.
 * Patterns: "must", "should not", "requires", "at least", "at most", "maximum", "minimum", etc.
 */

import { randomUUID } from "node:crypto";
import type { StepNode, ConstraintNode } from "../core/interfaces/index.js";

function nextConstraintId(): string {
  return `constr-${randomUUID()}`;
}

// Kept for backwards compatibility — no longer needed with UUID-based IDs
export function resetConstraintCounter(): void {}

const CONSTRAINT_PATTERNS = [
  /\b(must(?:\s+be)?)\b/i,
  /\b(must\s+not|must\s+never)\b/i,
  /\b(should\s+not|should\s+never)\b/i,
  /\b(requires?|required)\b/i,
  /\b(at\s+least|at\s+most)\b/i,
  /\b(maximum|minimum|max|min)\b/i,
  /\b(no\s+more\s+than|no\s+less\s+than)\b/i,
  /\b(only\s+if|unless)\b/i,
  /\b(locked|blocked|denied|forbidden|prohibited)\b/i,
  /\b(exceeds?|limit|threshold|cap)\b/i,
  /\b(valid(?:ate)?|invalid)\b/i,
  /\b(expire[sd]?|timeout)\b/i,
];

export function extractConstraints(steps: readonly StepNode[]): readonly ConstraintNode[] {
  const constraints: ConstraintNode[] = [];

  for (const step of steps) {
    const text = step.text;
    const isConstraint = CONSTRAINT_PATTERNS.some((p) => p.test(text));

    if (isConstraint) {
      constraints.push({
        id: nextConstraintId(),
        type: "constraint",
        name: text.slice(0, 60).trim(),
        rule: text,
        appliesTo: [step.scenarioId],
      });
    }
  }

  return constraints;
}
