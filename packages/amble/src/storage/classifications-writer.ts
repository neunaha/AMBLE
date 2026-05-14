/**
 * Classifications index writer and reader.
 *
 * PURPOSE:
 *   Persists governance classification results to specs/.amble/classifications.json.
 *   This is a COMPUTED INDEX — it can be rebuilt at any time from the fragment files.
 *   Never treat it as a source of truth; always recompute when fragments change.
 *
 *   Same design pattern as cross-refs.json: computed, deletable, rebuildable.
 *
 * SCHEMA:
 *   {
 *     "schema_version": 1,
 *     "generatedAt": "ISO-timestamp",
 *     "classifications": {
 *       "feature-name": { tier, reasons, matchedKeywords, confidence, ... }
 *     }
 *   }
 *
 * OPERATIONS:
 *   writeClassifications(specsDir, map)     — full overwrite of the index
 *   readClassifications(specsDir)           — read and validate the index
 *   upsertClassification(specsDir, name, r) — add/update a single entry
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ClassificationsIndex, ClassificationResult } from "../core/govern/classifier.js";
import { logger } from "../utils/logger.js";

const MODULE = "storage/classifications-writer";
const SCHEMA_VERSION = 1 as const;

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function indexPath(specsDir: string): string {
  return join(specsDir, ".amble", "classifications.json");
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Write the full classifications index to specs/.amble/classifications.json.
 * Creates the .amble directory if it doesn't exist.
 * Overwrites any existing file completely.
 *
 * @param specsDir - Absolute path to the specs/ directory
 * @param classifications - Map of featureName → ClassificationResult
 */
export function writeClassifications(
  specsDir: string,
  classifications: ReadonlyMap<string, ClassificationResult>,
): void {
  const ambleDir = join(specsDir, ".amble");
  mkdirSync(ambleDir, { recursive: true });

  const index: ClassificationsIndex = {
    schema_version: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    classifications: Object.fromEntries(classifications),
  };

  const path = indexPath(specsDir);
  writeFileSync(path, JSON.stringify(index, null, 2), "utf-8");

  logger.debug(MODULE, `Wrote ${classifications.size} classifications`, { path });
}

/**
 * Read the classifications index from disk.
 * Returns null if the file does not exist.
 * Throws if the file exists but is malformed or has an unsupported schema_version.
 *
 * @param specsDir - Absolute path to the specs/ directory
 * @returns Parsed index, or null if not found
 */
export function readClassifications(specsDir: string): ClassificationsIndex | null {
  const path = indexPath(specsDir);

  if (!existsSync(path)) {
    logger.debug(MODULE, "No classifications index found — not yet generated", { path });
    return null;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf-8") as string);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.warn(MODULE, `Failed to parse classifications.json: ${msg}`, { path });
    throw new Error(`classifications.json is not valid JSON: ${msg}`);
  }

  const index = raw as ClassificationsIndex;

  if (index.schema_version !== SCHEMA_VERSION) {
    throw new Error(
      `classifications.json schema_version ${index.schema_version} is not supported ` +
      `(expected ${SCHEMA_VERSION}). Delete the file and run 'amble classify --all' to regenerate.`
    );
  }

  logger.debug(MODULE, `Read classifications index`, {
    features: Object.keys(index.classifications).length,
    generatedAt: index.generatedAt,
  });

  return index;
}

/**
 * Add or update a single feature's classification in the existing index.
 * If no index exists, creates one with just this entry.
 * Safe to call after each `amble spec generate` invocation.
 *
 * @param specsDir - Absolute path to the specs/ directory
 * @param featureName - The feature slug (e.g. "user-authentication")
 * @param result - Classification result to store
 */
export function upsertClassification(
  specsDir: string,
  featureName: string,
  result: ClassificationResult,
): void {
  let existing: ClassificationsIndex | null;
  try {
    existing = readClassifications(specsDir);
  } catch {
    // Corrupted or incompatible file — start fresh
    logger.warn(MODULE, `Existing classifications.json is invalid, starting fresh`);
    existing = null;
  }

  const updated = new Map<string, ClassificationResult>(
    Object.entries(existing?.classifications ?? {}),
  );
  updated.set(featureName, result);

  writeClassifications(specsDir, updated);

  logger.debug(MODULE, `Upserted classification for "${featureName}"`, {
    tier: result.tier,
    confidence: result.confidence.toFixed(2),
  });
}
