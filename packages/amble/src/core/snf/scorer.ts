/**
 * SNF Scorer — computes a quality score (0-100) from SNF violations.
 *
 * PURPOSE:
 *   A numerical score makes spec quality comparable across features and
 *   trackable over time. The score feeds into the visualizer right panel
 *   and the `amble spec validate` output.
 *
 * SCORING MODEL:
 *   Base score: 100
 *   Deductions per violation type:
 *     - 1SNF definitive:  -15 (tests multiple behaviors → high ambiguity risk)
 *     - BCSF:             -12 (no constraint backing → untraceable assertion)
 *     - 1SNF heuristic:   -8  (possible packed behavior)
 *     - 2SNF:             -6  (mixed domain concern, warning only)
 *     - 3SNF:             -4  (embedded rule in Given, warning only)
 *   Floor: 0 (score never goes negative)
 *
 *   Grade thresholds:
 *     70-100: good
 *     40-69:  acceptable
 *      0-39:  poor
 *
 * RATIONALE FOR WEIGHTS:
 *   1SNF is most critical: ambiguous tests fail to localize bugs.
 *   BCSF is second: untraceable assertions mean the spec can't be verified.
 *   2SNF/3SNF are advisory: heuristic detections with false-positive risk.
 */

import type { SNFCheckResult, SNFViolation } from "./checker.js";

// ---------------------------------------------------------------------------
// Score deduction constants
// ---------------------------------------------------------------------------

const DEDUCTIONS: Record<string, number> = {
  // 1SNF: definitive (multiple When steps) — biggest deduction
  "1SNF_definitive": 15,
  // BCSF: definitive — second biggest
  "BCSF_definitive": 12,
  // 1SNF: heuristic (name contains " and ") — smaller deduction
  "1SNF_heuristic": 8,
  // 2SNF: best-effort heuristic
  "2SNF_heuristic": 6,
  // 3SNF: best-effort heuristic
  "3SNF_heuristic": 4,
};

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Grade label based on score range */
export type SNFGrade = "poor" | "acceptable" | "good";

/** Full quality score for a single feature */
export interface SNFScore {
  /** Feature name */
  readonly featureName: string;
  /** Overall quality score 0-100 */
  readonly overall: number;
  /** Grade label */
  readonly grade: SNFGrade;
  /** Per-form deduction breakdown */
  readonly deductions: {
    readonly snf1: number;
    readonly snf2: number;
    readonly snf3: number;
    readonly bcsf: number;
  };
  /** Total deducted points */
  readonly totalDeducted: number;
  /** Number of violations by type */
  readonly violationCounts: {
    readonly snf1: number;
    readonly snf2: number;
    readonly snf3: number;
    readonly bcsf: number;
  };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function deductionForViolation(v: SNFViolation): number {
  const key = `${v.type}_${v.definitive ? "definitive" : "heuristic"}`;
  return DEDUCTIONS[key] ?? 4; // safe fallback: 4 points
}

function gradeFromScore(score: number): SNFGrade {
  if (score >= 70) return "good";
  if (score >= 40) return "acceptable";
  return "poor";
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Compute an SNF quality score from a check result.
 *
 * @param checkResult - The output of checkSNF()
 * @returns SNFScore with overall score, grade, and per-form breakdown
 */
export function computeSNFScore(checkResult: SNFCheckResult): SNFScore {
  let snf1Deducted = 0;
  let snf2Deducted = 0;
  let snf3Deducted = 0;
  let bcsfDeducted = 0;

  for (const violation of checkResult.violations) {
    const deduction = deductionForViolation(violation);
    switch (violation.type) {
      case "1SNF": snf1Deducted += deduction; break;
      case "2SNF": snf2Deducted += deduction; break;
      case "3SNF": snf3Deducted += deduction; break;
      case "BCSF": bcsfDeducted += deduction; break;
    }
  }

  const totalDeducted = snf1Deducted + snf2Deducted + snf3Deducted + bcsfDeducted;
  const overall = Math.max(0, 100 - totalDeducted);
  const grade = gradeFromScore(overall);

  return {
    featureName: checkResult.featureName,
    overall,
    grade,
    deductions: {
      snf1: snf1Deducted,
      snf2: snf2Deducted,
      snf3: snf3Deducted,
      bcsf: bcsfDeducted,
    },
    totalDeducted,
    violationCounts: checkResult.counts,
  };
}
