/**
 * Gherkin Parser — wraps @cucumber/gherkin to produce typed AST.
 * Leaf module: zero internal dependencies. Consumed by generate/ and graph/.
 */

import { randomUUID } from "node:crypto";
import * as Gherkin from "@cucumber/gherkin";
import { GherkinClassicTokenMatcher } from "@cucumber/gherkin";
import * as Messages from "@cucumber/messages";
import type { FeatureNode, ScenarioNode, StepNode } from "../core/interfaces/index.js";

export interface ParseSuccess {
  readonly success: true;
  readonly feature: FeatureNode;
  readonly scenarios: readonly ScenarioNode[];
  readonly steps: readonly StepNode[];
  readonly raw: string;
}

export interface ParseError {
  readonly success: false;
  readonly errors: readonly string[];
}

export type ParseResult = ParseSuccess | ParseError;

function nextId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

// Kept for backwards compatibility — no longer needed with UUID-based IDs
export function resetIdCounter(): void {}

export function parseGherkin(source: string): ParseResult {
  if (!source.trim()) {
    return { success: false, errors: ["Empty input"] };
  }

  try {
    const uuidFn = Messages.IdGenerator.uuid();
    const builder = new Gherkin.AstBuilder(uuidFn);
    const matcher = new GherkinClassicTokenMatcher();
    const parser = new Gherkin.Parser(builder, matcher);

    const gherkinDocument = parser.parse(source);
    const feature = gherkinDocument.feature;

    if (!feature) {
      return { success: false, errors: ["No feature found in Gherkin source"] };
    }

    const featureNode: FeatureNode = {
      id: nextId("feat"),
      type: "feature",
      name: feature.name,
      description: feature.description?.trim() || undefined,
      tags: feature.tags.map((t) => t.name),
    };

    const scenarios: ScenarioNode[] = [];
    const steps: StepNode[] = [];

    for (const child of feature.children) {
      const scenario = child.scenario;
      if (!scenario) continue;

      const scenarioNode: ScenarioNode = {
        id: nextId("scen"),
        type: "scenario",
        name: scenario.name,
        featureId: featureNode.id,
        tags: scenario.tags.map((t) => t.name),
        isOutline: scenario.examples.length > 0,
      };
      scenarios.push(scenarioNode);

      for (const step of scenario.steps) {
        const keyword = normalizeKeyword(step.keyword.trim());
        const stepNode: StepNode = {
          id: nextId("step"),
          type: "step",
          keyword,
          text: step.text,
          scenarioId: scenarioNode.id,
        };
        steps.push(stepNode);
      }
    }

    return {
      success: true,
      feature: featureNode,
      scenarios,
      steps,
      raw: source,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown parse error";
    return { success: false, errors: [message] };
  }
}

function normalizeKeyword(
  keyword: string,
): "Given" | "When" | "Then" | "And" | "But" {
  const normalized = keyword.replace(/\s+/g, "");
  switch (normalized) {
    case "Given":
      return "Given";
    case "When":
      return "When";
    case "Then":
      return "Then";
    case "And":
      return "And";
    case "But":
      return "But";
    default:
      return "And"; // Fallback for * or unknown
  }
}
