/**
 * Spec Generator — takes GenerationContext, calls LLMGateway, validates output.
 * Uses GenerationContext interface (not hardcoded prompts).
 * Validates generated Gherkin through parser before returning.
 */

import type {
  GenerationContext,
  LLMGateway,
  LLMGatewayOptions,
  FeatureNode,
  ScenarioNode,
  StepNode,
  EntityNode,
} from "../interfaces/index.js";
import { parseGherkin } from "../../parser/gherkin-parser.js";
import { extractEntities } from "../../parser/entity-extractor.js";
import { buildPrompt } from "./prompts.js";

export interface GenerateSuccess {
  readonly success: true;
  readonly feature: FeatureNode;
  readonly scenarios: readonly ScenarioNode[];
  readonly steps: readonly StepNode[];
  readonly entities: readonly EntityNode[];
  readonly gherkinSource: string;
}

export interface GenerateError {
  readonly success: false;
  readonly error: string;
}

export type GenerateResult = GenerateSuccess | GenerateError;

export async function generateSpec(
  ctx: GenerationContext,
  gateway: LLMGateway,
  options?: LLMGatewayOptions,
): Promise<GenerateResult> {
  try {
    const messages = buildPrompt(ctx);
    const response = await gateway.chat(messages, options);

    // Strip markdown code fences if LLM wraps output
    const gherkinSource = stripCodeFences(response.content);

    // Validate through parser
    const parseResult = parseGherkin(gherkinSource);

    if (!parseResult.success) {
      return {
        success: false,
        error: `LLM generated invalid Gherkin: ${parseResult.errors.join(", ")}`,
      };
    }

    const entities = extractEntities(parseResult.steps);

    return {
      success: true,
      feature: parseResult.feature,
      scenarios: parseResult.scenarios,
      steps: parseResult.steps,
      entities,
      gherkinSource,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown generation error";
    return { success: false, error: message };
  }
}

function stripCodeFences(text: string): string {
  return text
    .replace(/^```(?:gherkin)?\s*\n/gm, "")
    .replace(/\n```\s*$/gm, "")
    .trim();
}
