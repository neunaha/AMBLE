/**
 * Fragment Reader — reads and validates fragment.json from disk using Zod.
 * Throws a descriptive error on missing file or schema mismatch.
 */

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod/v4";
import type { SpecFragment } from "../core/interfaces/index.js";
import { migrateFragment } from "./migration.js";

const EDGE_TYPES = [
  "CONTAINS",
  "REFERENCES",
  "DEPENDS_ON",
  "SHARES_STATE_WITH",
  "CONTRADICTS",
  "REFINES",
  "TRIGGERS",
  "TESTS",
  "TRACES_TO",
] as const;

const GraphEdgeSchema = z.object({
  id: z.string(),
  type: z.enum(EDGE_TYPES),
  source: z.string(),
  target: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const FeatureNodeSchema = z.object({
  id: z.string(),
  type: z.literal("feature"),
  name: z.string(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const ScenarioNodeSchema = z.object({
  id: z.string(),
  type: z.literal("scenario"),
  name: z.string(),
  featureId: z.string(),
  tags: z.array(z.string()).optional(),
  isOutline: z.boolean().optional(),
});

const StepNodeSchema = z.object({
  id: z.string(),
  type: z.literal("step"),
  keyword: z.enum(["Given", "When", "Then", "And", "But"]),
  text: z.string(),
  scenarioId: z.string(),
});

const EntityNodeSchema = z.object({
  id: z.string(),
  type: z.literal("entity"),
  name: z.string(),
  references: z.array(z.string()),
});

const ConstraintNodeSchema = z.object({
  id: z.string(),
  type: z.literal("constraint"),
  name: z.string(),
  rule: z.string(),
  appliesTo: z.array(z.string()),
});

const InterfaceNodeSchema = z.object({
  id: z.string(),
  type: z.literal("interface"),
  name: z.string(),
  method: z.string().optional(),
  path: z.string().optional(),
});

const SpecNodeSchema = z.discriminatedUnion("type", [
  FeatureNodeSchema,
  ScenarioNodeSchema,
  StepNodeSchema,
  EntityNodeSchema,
  ConstraintNodeSchema,
  InterfaceNodeSchema,
]);

const SpecFragmentSchema = z.object({
  schema_version: z.number().int().min(1),
  amble_version: z.string(),
  feature: z.string(),
  nodes: z.array(SpecNodeSchema),
  edges: z.array(GraphEdgeSchema),
  cross_refs: z.array(GraphEdgeSchema).optional(),
  gherkinSource: z.string().optional(),
});

export function readFragment(specsDir: string, featureName: string): SpecFragment {
  const fragmentPath = join(specsDir, featureName, ".amble", "fragment.json");

  if (!existsSync(fragmentPath)) {
    throw new Error(
      `Fragment not found for feature '${featureName}': ${fragmentPath} is missing`,
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(fragmentPath, "utf-8"));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse fragment.json for '${featureName}': ${msg}`);
  }

  // Auto-migrate fragments with missing or outdated schema_version
  const obj = raw as Record<string, unknown>;
  const version = typeof obj["schema_version"] === "number" ? obj["schema_version"] : 0;
  const normalized = version >= 1 ? raw : migrateFragment(raw);

  const result = SpecFragmentSchema.safeParse(normalized);
  if (!result.success) {
    const issues = result.error.issues.map((i) => i.message).join("; ");
    throw new Error(`Invalid fragment schema for '${featureName}': ${issues}`);
  }

  return {
    ...result.data,
    cross_refs: result.data.cross_refs ?? [],
  };
}
