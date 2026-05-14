/**
 * File Writer / Reader — writes and reads spec files to /specs/<feature>/.
 * Minimal for Phase 1: no index, no cross-refs, no rebuild.
 * Phase 2 adds index.json, cross-refs.json, and amble graph rebuild.
 */

import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  existsSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import type { SpecFragment } from "../core/interfaces/index.js";
import { getBaseName } from "../utils/strings.js";

export interface SpecFiles {
  readonly gherkinSource: string;
  readonly contractYaml: string;
  readonly fragment: SpecFragment;
}

export function writeSpecFiles(
  specsDir: string,
  featureName: string,
  files: SpecFiles,
): void {
  const featureDir = join(specsDir, featureName);
  const ambleDir = join(featureDir, ".amble");

  mkdirSync(ambleDir, { recursive: true });

  writeFileSync(
    join(featureDir, `${getBaseName(featureName)}.feature`),
    files.gherkinSource,
    "utf-8",
  );

  writeFileSync(
    join(featureDir, "contract.yaml"),
    files.contractYaml,
    "utf-8",
  );

  writeFileSync(
    join(ambleDir, "fragment.json"),
    JSON.stringify(files.fragment, null, 2),
    "utf-8",
  );
}

export function writeFragment(
  specsDir: string,
  featureName: string,
  fragment: SpecFragment,
): void {
  const ambleDir = join(specsDir, featureName, ".amble");
  mkdirSync(ambleDir, { recursive: true });
  writeFileSync(
    join(ambleDir, "fragment.json"),
    JSON.stringify(fragment, null, 2),
    "utf-8",
  );
}

export function readFeatureList(specsDir: string): readonly string[] {
  if (!existsSync(specsDir)) return [];

  return readdirSync(specsDir).filter((name) => {
    if (name.startsWith(".")) return false;
    const fullPath = join(specsDir, name);
    return statSync(fullPath).isDirectory();
  });
}

export function readFeature(specsDir: string, featureName: string): string {
  const featureDir = join(specsDir, featureName);

  if (!existsSync(featureDir)) {
    throw new Error(`Feature '${featureName}' not found in ${specsDir}`);
  }

  // Find the .feature file
  const files = readdirSync(featureDir).filter((f) => f.endsWith(".feature"));
  if (files.length === 0) {
    throw new Error(`No .feature file found in ${featureDir}`);
  }

  return readFileSync(join(featureDir, files[0] as string), "utf-8");
}

