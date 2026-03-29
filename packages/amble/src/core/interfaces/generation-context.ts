/**
 * GenerationContext — input to the spec generator.
 * Designed with extension slots for Phase 5 (SIE patterns, domain templates).
 * These fields are empty in Phase 1 but prevent rework later.
 */

import type { SpecFragment } from "./spec-types.js";

export interface LearnedPattern {
  readonly domain: string;
  readonly pattern: string;
  readonly confidence: number;
  readonly source: "sie" | "manual";
}

export interface DomainTemplate {
  readonly name: string;
  readonly categories: readonly string[];
  readonly description: string;
}

export interface GenerationContext {
  readonly userIntent: string;
  readonly featureName?: string;
  readonly existingGraph?: readonly SpecFragment[];
  readonly learnedPatterns?: readonly LearnedPattern[];
  readonly domainTemplates?: readonly DomainTemplate[];
  readonly projectContext?: string;
}
