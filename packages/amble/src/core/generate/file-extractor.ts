/**
 * File Feature Extractor — reads a requirements document and
 * uses LLM to extract distinct features for batch spec generation.
 */

import type { LLMGateway, LLMMessage } from "../interfaces/index.js";

export interface ExtractedFeature {
  readonly name: string;
  readonly intent: string;
}

export interface ExtractionSuccess {
  readonly success: true;
  readonly features: readonly ExtractedFeature[];
}

export interface ExtractionError {
  readonly success: false;
  readonly error: string;
}

export type ExtractionResult = ExtractionSuccess | ExtractionError;

const EXTRACTION_PROMPT = `You are a requirements analyst. Given a document, extract distinct software features.

Return ONLY valid JSON (no markdown, no explanation) in this exact format:
{
  "features": [
    { "name": "feature-slug-name", "intent": "One sentence describing what this feature does" },
    ...
  ]
}

Rules:
- "name" must be lowercase with hyphens only (e.g., "user-authentication", "payment-processing")
- "intent" should be a clear, complete sentence a developer could use to generate Gherkin specs
- Extract 2-10 features. Combine trivially related items. Split genuinely independent capabilities.
- If the document is unclear, extract what you can and describe intent as precisely as possible.`;

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 40) || "unnamed-feature";
}

// Rough token estimate: ~4 chars per token
// Anthropic limit: 200K tokens. System prompt ~500 tokens. Response ~4K tokens.
// Safe user content limit: ~180K tokens = ~720K chars
const MAX_CHARS = 500000; // ~125K tokens — conservative, avoids edge cases
const CHARS_PER_TOKEN = 4;

function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

function truncateToFit(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  // Truncate at a paragraph boundary if possible
  const cut = text.slice(0, maxChars);
  const lastParagraph = cut.lastIndexOf("\n\n");
  const cleanCut = lastParagraph > maxChars * 0.8 ? cut.slice(0, lastParagraph) : cut;
  return { text: cleanCut + "\n\n[... document truncated due to size ...]", truncated: true };
}

export async function extractFeaturesFromText(
  documentText: string,
  gateway: LLMGateway,
): Promise<ExtractionResult> {
  if (!documentText.trim()) {
    return { success: false, error: "Document text is empty" };
  }

  // Check file size before sending to LLM
  const tokenEstimate = estimateTokens(documentText);
  let textToSend = documentText;

  if (tokenEstimate > 150000) {
    const { text, truncated } = truncateToFit(documentText, MAX_CHARS);
    if (truncated) {
      // Log the truncation for the user
      const originalTokens = tokenEstimate;
      const truncatedTokens = estimateTokens(text);
      console.log(`  ⚠ Document is very large (~${originalTokens.toLocaleString()} tokens).`);
      console.log(`    Truncated to ~${truncatedTokens.toLocaleString()} tokens to fit LLM context.`);
      console.log(`    For best results, split into smaller documents.\n`);
    }
    textToSend = text;
  }

  try {
    const messages: readonly LLMMessage[] = [
      { role: "system", content: EXTRACTION_PROMPT },
      { role: "user", content: textToSend },
    ];

    const response = await gateway.chat(messages);

    // Strip code fences if present
    const cleaned = response.content
      .replace(/^```(?:json)?\s*\n/gm, "")
      .replace(/\n```\s*$/gm, "")
      .trim();

    let parsed: { features?: Array<{ name?: string; intent?: string }> };
    try {
      parsed = JSON.parse(cleaned) as typeof parsed;
    } catch {
      return {
        success: false,
        error: `Failed to parse LLM response as JSON. Raw: ${cleaned.slice(0, 200)}`,
      };
    }

    if (!parsed.features || !Array.isArray(parsed.features) || parsed.features.length === 0) {
      return { success: false, error: "No features extracted from document" };
    }

    // Validate and slugify names
    const features: ExtractedFeature[] = parsed.features
      .filter((f): f is { name: string; intent: string } =>
        typeof f.name === "string" && typeof f.intent === "string" && f.intent.trim().length > 0,
      )
      .map((f) => ({
        name: /^[a-z][a-z0-9-]*$/.test(f.name) ? f.name : slugify(f.name),
        intent: f.intent.trim(),
      }));

    if (features.length === 0) {
      return { success: false, error: "No valid features after parsing" };
    }

    return { success: true, features };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown extraction error";
    return { success: false, error: message };
  }
}
