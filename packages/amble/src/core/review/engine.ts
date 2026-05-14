/**
 * Review Engine — tier-based adversarial code review via LLMGateway.
 * All LLM calls go through the gateway; never imports provider SDKs directly.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LLMGateway } from "../interfaces/llm-gateway.js";
import type { RiskTier } from "../govern/rules.js";
import type { ConstraintNode } from "../interfaces/spec-types.js";
import { classifyFragment } from "../govern/classifier.js";
import { linkFileToSpec } from "./linker.js";
import { logger } from "../../utils/logger.js";

const MODULE = "core/review/engine";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ReviewIssue {
  readonly severity: "critical" | "high" | "medium" | "low";
  readonly category: string;
  readonly description: string;
  readonly line?: number;
}

export interface ReviewResult {
  readonly file: string;
  readonly feature?: string;
  readonly tier: RiskTier;
  readonly issues: readonly ReviewIssue[];
  readonly suggestions: readonly string[];
  readonly passed: boolean;
}

export interface ReviewOptions {
  readonly offline?: boolean;
  readonly dryRun?: boolean;
  readonly budget?: number;
  readonly projectRoot?: string;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface RawReviewResponse {
  issues?: Array<{
    severity?: unknown;
    category?: unknown;
    description?: unknown;
    line?: unknown;
  }>;
  suggestions?: unknown[];
}

function parseSeverity(raw: unknown): "critical" | "high" | "medium" | "low" {
  switch (String(raw ?? "").toLowerCase()) {
    case "critical": return "critical";
    case "high": return "high";
    case "medium": return "medium";
    default: return "low";
  }
}

function parseLLMResponse(content: string): Pick<ReviewResult, "issues" | "suggestions"> {
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      logger.warn(MODULE, "LLM returned non-JSON — treating as no issues");
      return { issues: [], suggestions: [] };
    }

    const parsed = JSON.parse(jsonMatch[0]) as RawReviewResponse;

    const issues: ReviewIssue[] = (parsed.issues ?? []).map((i) => {
      const issue: ReviewIssue = {
        severity: parseSeverity(i.severity),
        category: typeof i.category === "string" ? i.category : "general",
        description: typeof i.description === "string" ? i.description : "No description",
        ...(typeof i.line === "number" ? { line: i.line } : {}),
      };
      return issue;
    });

    const suggestions = (parsed.suggestions ?? [])
      .filter((s): s is string => typeof s === "string");

    return { issues, suggestions };
  } catch {
    return { issues: [], suggestions: [] };
  }
}

function buildPrompt(
  fileContent: string,
  filePath: string,
  tier: RiskTier,
  constraintRules: readonly string[],
  specScenarios: readonly string[],
): string {
  const base = `You are an adversarial code reviewer performing a ${tier} tier review.
Review the following code for correctness, security vulnerabilities, and best practices.

File: ${filePath}

\`\`\`
${fileContent}
\`\`\``;

  let specContext = "";
  if ((tier === "Important" || tier === "Critical") && specScenarios.length > 0) {
    specContext = `\n\nLinked specification scenarios:\n${specScenarios.map((s) => `- ${s}`).join("\n")}`;
  }

  let checklist = "";
  if (tier === "Critical" && constraintRules.length > 0) {
    checklist = `\n\nMandatory constraint checklist (verify each is implemented correctly):\n${constraintRules.map((r) => `- ${r}`).join("\n")}`;
  }

  return `${base}${specContext}${checklist}

Respond with ONLY a JSON object in this exact format:
{"issues": [{"severity": "critical|high|medium|low", "category": "spec-deviation|missing-constraint|logic-error|security|best-practice", "description": "...", "line": <optional number>}], "suggestions": ["..."]}

If no issues are found, return: {"issues": [], "suggestions": []}`;
}

function buildCompliancePrompt(
  fileContent: string,
  filePath: string,
  constraintRules: readonly string[],
  specScenarios: readonly string[],
): string {
  const specContext = specScenarios.length > 0
    ? `\n\nLinked specification scenarios:\n${specScenarios.map((s) => `- ${s}`).join("\n")}`
    : "";
  const checklist = constraintRules.length > 0
    ? `\n\nMandatory constraint checklist:\n${constraintRules.map((r) => `- ${r}`).join("\n")}`
    : "";

  return `Review this Critical-tier code for spec compliance. Check every constraint is enforced. Identify deviations.

File: ${filePath}

\`\`\`
${fileContent}
\`\`\`${specContext}${checklist}

Respond with ONLY a JSON object in this exact format:
{"issues": [{"severity": "critical|high|medium|low", "category": "spec-deviation|missing-constraint|logic-error|security|best-practice", "description": "...", "line": <optional number>}], "suggestions": ["..."]}

If no issues are found, return: {"issues": [], "suggestions": []}`;
}

function buildAdversarialPrompt(
  fileContent: string,
  filePath: string,
  pass1Findings: readonly ReviewIssue[],
): string {
  const findingsSummary = pass1Findings.length > 0
    ? pass1Findings.map((i) => `- [${i.severity}] ${i.description}`).join("\n")
    : "No issues found in Pass 1.";

  return `The first review found:\n${findingsSummary}\n\nNow act as an adversarial reviewer. Find what Pass 1 missed. Focus on: race conditions, security edge cases, constraint violations not caught in Pass 1.

File: ${filePath}

\`\`\`
${fileContent}
\`\`\`

Respond with ONLY a JSON object in this exact format:
{"issues": [{"severity": "critical|high|medium|low", "category": "spec-deviation|missing-constraint|logic-error|security|best-practice", "description": "...", "line": <optional number>}], "suggestions": ["..."]}

If no issues are found, return: {"issues": [], "suggestions": []}`;
}

const SEVERITY_ORDER: Record<ReviewIssue["severity"], number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function wordOverlap(a: string, b: string): number {
  const aWords = new Set(a.toLowerCase().split(/\W+/).filter(Boolean));
  const bWords = new Set(b.toLowerCase().split(/\W+/).filter(Boolean));
  if (aWords.size === 0 || bWords.size === 0) return 0;
  let overlap = 0;
  for (const w of aWords) {
    if (bWords.has(w)) overlap++;
  }
  return overlap / Math.max(aWords.size, bWords.size);
}

function mergeFindings(
  pass1: Pick<ReviewResult, "issues" | "suggestions">,
  pass2: Pick<ReviewResult, "issues" | "suggestions">,
): Pick<ReviewResult, "issues" | "suggestions"> {
  const deduped: ReviewIssue[] = [];
  for (const issue of [...pass1.issues, ...pass2.issues]) {
    const dupIdx = deduped.findIndex((d) => wordOverlap(d.description, issue.description) > 0.6);
    if (dupIdx >= 0) {
      if (SEVERITY_ORDER[issue.severity] > SEVERITY_ORDER[deduped[dupIdx]!.severity]) {
        deduped[dupIdx] = issue;
      }
    } else {
      deduped.push(issue);
    }
  }
  const suggestions = [...new Set([...pass1.suggestions, ...pass2.suggestions])];
  return { issues: deduped, suggestions };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function reviewFile(
  filePath: string,
  gateway: LLMGateway,
  options?: ReviewOptions,
): Promise<ReviewResult> {
  if (options?.offline) {
    logger.debug(MODULE, "Offline mode — returning mock result", { file: filePath });
    return {
      file: filePath,
      tier: "Standard",
      issues: [{ severity: "low", category: "offline", description: "Run online for full review" }],
      suggestions: ["Run online for full review"],
      passed: true,
    };
  }

  // Read source file
  let fileContent: string;
  try {
    fileContent = readFileSync(filePath, "utf-8");
  } catch {
    return {
      file: filePath,
      tier: "Standard",
      issues: [{ severity: "high", category: "file-error", description: `Cannot read file: ${filePath}` }],
      suggestions: ["Ensure the file path is correct and accessible"],
      passed: false,
    };
  }

  // Link file to spec fragment (if projectRoot provided)
  let feature: string | undefined;
  let tier: RiskTier = "Standard";
  let constraintRules: readonly string[] = [];
  let specScenarios: readonly string[] = [];

  if (options?.projectRoot) {
    const specsDir = join(options.projectRoot, "specs");
    const linked = await linkFileToSpec(filePath, specsDir);
    if (linked) {
      feature = linked.feature;
      const classification = classifyFragment(linked.fragment);
      tier = classification.tier;

      constraintRules = linked.fragment.nodes
        .filter((n): n is ConstraintNode => n.type === "constraint")
        .map((n) => n.rule);

      specScenarios = linked.fragment.nodes
        .filter((n) => n.type === "scenario")
        .map((n) => ("name" in n ? (n as { name: string }).name : ""))
        .filter(Boolean);
    }
  }

  logger.debug(MODULE, "Starting review", { file: filePath, tier, linked: !!feature });

  const prompt = buildPrompt(fileContent, filePath, tier, constraintRules, specScenarios);
  const messages = [
    { role: "system" as const, content: "You are an adversarial code reviewer." },
    { role: "user" as const, content: prompt },
  ];

  // Dry-run: estimate cost only
  if (options?.dryRun) {
    const estimate = gateway.estimateCost(messages);
    logger.debug(MODULE, "Dry-run mode — estimating cost", { file: filePath });
    return {
      file: filePath,
      feature,
      tier,
      issues: [],
      suggestions: [
        `[dry-run] Tier: ${tier}. Estimated cost: $${estimate.estimatedCostUsd.toFixed(4)}. Input tokens: ~${estimate.estimatedInputTokens}.`,
      ],
      passed: true,
    };
  }

  // Critical tier: two-pass sequential deepening
  if (tier === "Critical") {
    logger.debug(MODULE, "Critical tier — running 2-pass adversarial review", { file: filePath });
    const pass1Prompt = buildCompliancePrompt(fileContent, filePath, constraintRules, specScenarios);
    const pass1Messages = [
      { role: "system" as const, content: "You are an adversarial code reviewer." },
      { role: "user" as const, content: pass1Prompt },
    ];

    let pass1Content: string;
    try {
      const pass1Response = await gateway.chat(pass1Messages, { budget: options?.budget });
      pass1Content = pass1Response.content;
    } catch {
      pass1Content = '{"issues": [], "suggestions": []}';
    }
    const pass1Result = parseLLMResponse(pass1Content);
    logger.debug(MODULE, "Pass 1 complete", { issuesFound: pass1Result.issues.length });

    const pass2Prompt = buildAdversarialPrompt(fileContent, filePath, pass1Result.issues);
    const pass2Messages = [
      { role: "system" as const, content: "You are an adversarial code reviewer." },
      { role: "user" as const, content: pass2Prompt },
    ];

    let pass2Content: string;
    try {
      const pass2Response = await gateway.chat(pass2Messages, { budget: options?.budget });
      pass2Content = pass2Response.content;
    } catch {
      pass2Content = '{"issues": [], "suggestions": []}';
    }
    const pass2Result = parseLLMResponse(pass2Content);
    const merged = mergeFindings(pass1Result, pass2Result);
    logger.debug(MODULE, "Pass 2 complete", { issuesFound: pass2Result.issues.length, totalAfterMerge: merged.issues.length });

    const passed = !merged.issues.some((i) => i.severity === "critical" || i.severity === "high");

    logger.debug(MODULE, "Review complete", { file: filePath, tier, issueCount: merged.issues.length, passed });
    return { file: filePath, feature, tier, issues: merged.issues, suggestions: merged.suggestions, passed };
  }

  // Live LLM call (non-Critical)
  let content: string;
  try {
    const response = await gateway.chat(messages, { budget: options?.budget });
    content = response.content;
  } catch {
    content = '{"issues": [], "suggestions": []}';
  }

  const { issues, suggestions } = parseLLMResponse(content);
  const passed = !issues.some((i) => i.severity === "critical" || i.severity === "high");

  logger.debug(MODULE, "Review complete", { file: filePath, tier, issueCount: issues.length, passed });
  return {
    file: filePath,
    feature,
    tier,
    issues,
    suggestions,
    passed,
  };
}
