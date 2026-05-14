/**
 * Prompt builder — constructs LLM prompts from GenerationContext.
 * AMBLE Gherkin Principles are baked into the system prompt.
 */

import type { GenerationContext, LLMMessage } from "../interfaces/index.js";

const SYSTEM_PROMPT = `You are an AMBLE specification generator. You produce precise, structured Gherkin specifications from plain English intent descriptions.

## AMBLE Gherkin Principles (follow strictly)

1. Each scenario tests exactly ONE behavior
2. Use domain language, not UI language (say "user authenticates" not "user clicks login button")
3. Declarative over imperative: describe WHAT, not HOW
4. Use Scenario Outlines with parameterized examples for variations — this prevents hardcoding
5. Max 7-8 steps per scenario
6. Steps should be reusable across features
7. Concrete examples over abstract descriptions
8. Include edge cases: invalid input, boundary values, error conditions, authorization failures

## Output Format

Return ONLY valid Gherkin syntax. No markdown code blocks. No explanations before or after.
Start with "Feature:" and include:
- Feature name and description
- Multiple scenarios covering happy path and edge cases
- Scenario Outlines with Examples tables for parameterized variations
- Tags for categorization (@auth, @critical, @payment, etc.)`;

export function buildPrompt(ctx: GenerationContext): readonly LLMMessage[] {
  const messages: LLMMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
  ];

  let userContent = `Generate Gherkin specifications for the following feature:\n\n${ctx.userIntent}`;

  if (ctx.featureName) {
    userContent += `\n\nFeature name: ${ctx.featureName}`;
  }

  if (ctx.projectContext) {
    userContent += `\n\nProject context: ${ctx.projectContext}`;
  }

  if (ctx.learnedPatterns && ctx.learnedPatterns.length > 0) {
    userContent += "\n\nLearned patterns to incorporate:";
    for (const pattern of ctx.learnedPatterns) {
      userContent += `\n- [${pattern.domain}] ${pattern.pattern}`;
    }
  }

  if (ctx.domainTemplates && ctx.domainTemplates.length > 0) {
    userContent += "\n\nDomain template categories to cover:";
    for (const template of ctx.domainTemplates) {
      userContent += `\n- ${template.name}: ${template.categories.join(", ")}`;
    }
  }

  if (ctx.existingGraph && ctx.existingGraph.length > 0) {
    userContent += "\n\nExisting specification graph (generate specs consistent with these):";
    for (const fragment of ctx.existingGraph) {
      userContent += `\n- Feature: ${fragment.feature}`;
      const entityNames = fragment.nodes
        .filter((n) => n.type === "entity")
        .map((n) => (n as { name: string }).name);
      if (entityNames.length > 0) {
        userContent += ` (entities: ${entityNames.slice(0, 5).join(", ")})`;
      }
    }
  }

  messages.push({ role: "user", content: userContent });

  return messages;
}
