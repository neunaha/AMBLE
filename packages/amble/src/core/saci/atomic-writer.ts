import * as defaultNodeFs from "node:fs";
import { join } from "node:path";
import type { SpecFragment } from "../interfaces/index.js";
import type { SpecGraph } from "../interfaces/index.js";
import type { ValidationResult } from "../interfaces/index.js";
import type { ChangeSet } from "./change-set.js";
import type { ConsistencyChecker } from "./consistency-checker.js";
import { readFeatureList } from "../../storage/file-writer.js";

export interface AtomicWriteSuccess {
  readonly success: true;
  readonly featuresWritten: readonly string[];
}

export interface AtomicWriteError {
  readonly success: false;
  readonly validationResults: readonly ValidationResult[];
  readonly featuresWritten: readonly string[];
}

export type AtomicWriteResult = AtomicWriteSuccess | AtomicWriteError;

export interface AtomicWriter {
  write(
    specsDir: string,
    changeSet: ChangeSet,
    buildGraph: (fragments: readonly SpecFragment[]) => SpecGraph,
    checker?: ConsistencyChecker,
  ): Promise<AtomicWriteResult>;
}

// ---------------------------------------------------------------------------
// Fs operations interface — injectable for testing crash/cleanup paths
// ---------------------------------------------------------------------------

interface FsOps {
  mkdirSync: typeof defaultNodeFs.mkdirSync;
  writeFileSync: typeof defaultNodeFs.writeFileSync;
  renameSync: typeof defaultNodeFs.renameSync;
  existsSync: typeof defaultNodeFs.existsSync;
  readFileSync: typeof defaultNodeFs.readFileSync;
  unlinkSync: typeof defaultNodeFs.unlinkSync;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function readFragmentIfExists(
  specsDir: string,
  featureName: string,
  fs: FsOps,
): SpecFragment | null {
  const fragmentPath = join(specsDir, featureName, ".amble", "fragment.json");
  if (!fs.existsSync(fragmentPath)) return null;
  try {
    const content = fs.readFileSync(fragmentPath, "utf-8") as string;
    return JSON.parse(content) as SpecFragment;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createAtomicWriter(fsOps?: Partial<FsOps>): AtomicWriter {
  const fs: FsOps = {
    mkdirSync: defaultNodeFs.mkdirSync,
    writeFileSync: defaultNodeFs.writeFileSync,
    renameSync: defaultNodeFs.renameSync,
    existsSync: defaultNodeFs.existsSync,
    readFileSync: defaultNodeFs.readFileSync,
    unlinkSync: defaultNodeFs.unlinkSync,
    ...fsOps,
  };

  return {
    async write(
      specsDir: string,
      changeSet: ChangeSet,
      buildGraph: (fragments: readonly SpecFragment[]) => SpecGraph,
      checker?: ConsistencyChecker,
    ): Promise<AtomicWriteResult> {
      // Step 1: Build merged fragment set (all existing + changeSet overlay).
      // Load ALL existing features so the consistency check runs against the
      // full graph, not just the features being written (SACI correctness).
      const existingFeatures = readFeatureList(specsDir);
      const mergedFragments = new Map<string, SpecFragment>();

      for (const featureName of existingFeatures) {
        const frag = readFragmentIfExists(specsDir, featureName, fs);
        if (frag !== null) mergedFragments.set(featureName, frag);
      }

      // changeSet wins on conflict
      for (const [featureName, fragment] of changeSet) {
        mergedFragments.set(featureName, fragment);
      }

      // Step 2: Build graph from merged set
      const graph = buildGraph([...mergedFragments.values()]);

      // Step 3: Validate if checker provided
      if (checker !== undefined) {
        const results = checker.check(graph);
        const hasError = results.some(
          (r) => r.valid === false && r.severity === "error",
        );
        if (hasError) {
          return { success: false, validationResults: results, featuresWritten: [] };
        }
      }

      // Step 4: Write changeSet fragments atomically via temp-file-rename.
      const writtenTmpPaths: string[] = [];
      const featuresWritten: string[] = [];

      try {
        for (const [featureName, fragment] of changeSet) {
          const ambleDir = join(specsDir, featureName, ".amble");
          fs.mkdirSync(ambleDir, { recursive: true });

          const targetPath = join(ambleDir, "fragment.json");
          const tmpPath = join(ambleDir, "fragment.json.tmp");

          fs.writeFileSync(tmpPath, JSON.stringify(fragment, null, 2), "utf-8");
          writtenTmpPaths.push(tmpPath);

          fs.renameSync(tmpPath, targetPath);
          // tmp path promoted to target; remove from cleanup list
          writtenTmpPaths.pop();
          featuresWritten.push(featureName);
        }
      } catch (err) {
        // Attempt cleanup of any remaining .tmp files
        for (const tmpPath of writtenTmpPaths) {
          try {
            fs.unlinkSync(tmpPath);
          } catch {
            // best-effort cleanup
          }
        }
        return {
          success: false,
          validationResults: [
            {
              valid: false,
              severity: "error",
              message: `Atomic write failed: ${err instanceof Error ? err.message : String(err)}`,
              source: "saci/atomic-writer",
            },
          ],
          featuresWritten: [],
        };
      }

      return { success: true, featuresWritten };
    },
  };
}
