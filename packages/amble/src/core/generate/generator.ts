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
  ConstraintNode,
  InterfaceNode,
  GraphEdge,
} from "../interfaces/index.js";
import { parseGherkin } from "../../parser/gherkin-parser.js";
import { extractEntities } from "../../parser/entity-extractor.js";
import { buildIntraFeatureEdges } from "../../parser/edge-builder.js";
import { extractConstraints } from "../../parser/constraint-extractor.js";
import { extractInterfaces } from "../../parser/interface-extractor.js";
import { buildPrompt } from "./prompts.js";

export interface GenerateSuccess {
  readonly success: true;
  readonly feature: FeatureNode;
  readonly scenarios: readonly ScenarioNode[];
  readonly steps: readonly StepNode[];
  readonly entities: readonly EntityNode[];
  readonly constraints: readonly ConstraintNode[];
  readonly interfaces: readonly InterfaceNode[];
  readonly edges: readonly GraphEdge[];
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
    const constraints = extractConstraints(parseResult.steps);
    const interfaces = extractInterfaces(parseResult.steps);
    const edges = buildIntraFeatureEdges(
      parseResult.feature,
      parseResult.scenarios,
      parseResult.steps,
      entities,
      constraints,
    );

    return {
      success: true,
      feature: parseResult.feature,
      scenarios: parseResult.scenarios,
      steps: parseResult.steps,
      entities,
      constraints,
      interfaces,
      edges,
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
