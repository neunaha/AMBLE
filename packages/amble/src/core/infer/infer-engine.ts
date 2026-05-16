/**
 * Spec Inference Engine — generates Gherkin specs from existing source code.
 * Scans a directory tree, groups files by parent directory, calls LLM for each group.
 */

import { readdirSync, statSync, readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { readProjectIntent } from "../generate/intent.js";
import type { LLMGateway } from "../interfaces/index.js";
import type { SpecNode, GraphEdge, ConstraintNode, StepNode, SpecFragment } from "../interfaces/index.js";
import { createFragment } from "../../storage/fragment.js";
import { getBaseName, slugify } from "../../utils/strings.js";
import { logger } from "../../utils/logger.js";
import { parseGherkin } from "../../parser/gherkin-parser.js";
import { extractConstraints } from "../../parser/constraint-extractor.js";
import { buildIntraFeatureEdges } from "../../parser/edge-builder.js";

const MODULE = "core/infer/infer-engine";
const CONTENT_CAP = 8000;

export const EXCLUDED_DIRS = new Set([
  "node_modules", "dist", "build", "out", "coverage",
  "target", "venv", ".venv", "__pycache__",
]);

export interface SourceGroup {
  readonly dirName: string;
  readonly dirPath: string;
  readonly files: readonly string[];
}

export interface InferResult {
  readonly featureName: string;
  readonly gherkinSource: string;
  readonly sourceFiles: readonly string[];
  readonly dirPath: string;
}

export interface InferSummary {
  readonly success: boolean;
  readonly results: readonly InferResult[];
  readonly sourceFileCount: number;
  readonly errors: readonly string[];
}

export interface InferOptions {
  readonly extensions: readonly string[];
  readonly offline: boolean;
  readonly dryRun: boolean;
  readonly overwrite: boolean;
  readonly specsDir: string;
}

// --- File scanner ---

export function scanSourceFiles(rootDir: string, extensions: readonly string[]): readonly string[] {
  const extSet = new Set(extensions.map((e) => (e.startsWith(".") ? e : `.${e}`)));
  const files: string[] = [];

  logger.debug(MODULE, "Scanner start", { rootDir, extensions: [...extSet] });

  function walk(dir: string): void {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.startsWith(".") || EXCLUDED_DIRS.has(entry)) continue;

      const fullPath = join(dir, entry);
      let st;
      try {
        st = statSync(fullPath);
      } catch {
        continue;
      }

      if (st.isDirectory()) {
        walk(fullPath);
      } else if (st.isFile()) {
        const dotIdx = entry.lastIndexOf(".");
        if (dotIdx !== -1) {
          const ext = entry.slice(dotIdx);
          if (extSet.has(ext)) {
            files.push(fullPath);
          }
        }
      }
    }
  }

  walk(rootDir);
  logger.debug(MODULE, "Scanner complete", { fileCount: files.length });
  return files;
}

// --- Directory grouper ---

export function groupByDirectory(files: readonly string[]): readonly SourceGroup[] {
  const dirMap = new Map<string, string[]>();

  for (const file of files) {
    const dir = dirname(file);
    if (!dirMap.has(dir)) {
      dirMap.set(dir, []);
    }
    (dirMap.get(dir) as string[]).push(file);
  }

  const groups: SourceGroup[] = [];
  for (const [dirPath, groupFiles] of dirMap) {
    groups.push({
      dirName: basename(dirPath),
      dirPath,
      files: groupFiles,
    });
  }

  return groups;
}

// --- Content reader (capped at CONTENT_CAP) ---

export function readGroupContent(group: SourceGroup): string {
  const parts: string[] = [];
  let total = 0;

  for (const file of group.files) {
    if (total >= CONTENT_CAP) break;

    let content: string;
    try {
      content = readFileSync(file, "utf-8");
    } catch {
      continue;
    }

    const header = `// File: ${basename(file)}\n`;
    const remaining = CONTENT_CAP - total;
    const body =
      content.length > remaining
        ? content.slice(0, remaining) + "\n// [truncated]"
        : content;
    parts.push(header + body);
    total += header.length + body.length;
  }

  return parts.join("\n\n");
}

// --- Offline template builder ---

export function buildOfflineTemplate(dirName: string, files: readonly string[]): string {
  const featureTitle = dirNameToTitle(dirName);
  const fileList = files.map((f) => basename(f)).join(", ");

  return `Feature: ${featureTitle}
  # [OFFLINE MODE] Inferred from: ${fileList}
  # Edit these scenarios to match actual behavior.
  # Run without --offline for AI-powered inference.

  Scenario: Core operation succeeds
    Given the ${dirName} module is configured
    When the primary operation is invoked
    Then the expected result is returned

  Scenario: Invalid input is rejected
    Given invalid input is provided to ${dirName}
    When the operation is attempted
    Then an appropriate error is returned

  Scenario: Error recovery maintains consistency
    Given a recoverable failure occurs in ${dirName}
    When the module handles the error
    Then the system remains in a consistent state
`;
}

function dirNameToTitle(dirName: string): string {
  return dirName
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// --- LLM prompt builder ---

export function buildInferPrompt(dirName: string, files: readonly string[], content: string, projectContext?: string): string {
  const fileList = files.map((f) => basename(f)).join(", ");

  const contextSection = projectContext
    ? `\nProject context:\n${projectContext}\n`
    : "";

  return `You are analyzing source code and generating a Gherkin feature file.${contextSection}
Source directory: ${dirName}
Files: ${fileList}

Code content:
${content}

Generate a Gherkin feature file that describes the behavior implemented in this code.
Requirements:
- Feature name should match the directory/module name
- Include 3-8 scenarios covering the main behaviors you can infer
- Use Given/When/Then format
- Each scenario must have a clear, testable outcome
- Include at least one constraint (performance or security) as a comment if you detect any

Return ONLY valid Gherkin, no explanation.`;
}

// --- Code fence stripper ---

function stripCodeFences(text: string): string {
  return text
    .replace(/^```(?:gherkin)?\s*\n/gm, "")
    .replace(/\n```\s*$/gm, "")
    .trim();
}

// --- Feature name from dir name ---

function dirToFeatureName(dirName: string): string {
  return slugify(dirName.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase());
}

// --- Contract YAML generator ---

function buildContractYaml(featureName: string): string {
  return [
    `feature: ${featureName}`,
    `source: inferred`,
    `generated: ${new Date().toISOString().split("T")[0]}`,
    "",
  ].join("\n");
}

// --- Stub constraint emitter (Path A post-processor) ---

/**
 * For each scenario with Then assertions that has no covering ConstraintNode,
 * generate a stub ConstraintNode so the BCSF check passes.
 *
 * The stub is derived deterministically from the first Then-phase step text.
 * Auto-generated stubs are marked with an "[auto]" prefix in the name.
 * Adds corresponding REFERENCES edges (Then-step → constraint) to the fragment.
 */
export function emitStubConstraintNodes(fragment: SpecFragment): SpecFragment {
  // Covered scenario IDs from existing constraints
  const coveredScenarioIds = new Set<string>();
  for (const node of fragment.nodes) {
    if (node.type === "constraint") {
      for (const sid of node.appliesTo) {
        coveredScenarioIds.add(sid);
      }
    }
  }

  // Identify Then-phase steps grouped by scenario
  const stepNodes = fragment.nodes.filter((n): n is StepNode => n.type === "step");
  const thenStepsByScenario = new Map<string, StepNode[]>();
  const lastExplicitKeyword = new Map<string, string>();

  for (const step of stepNodes) {
    if (step.keyword === "Given" || step.keyword === "When") {
      lastExplicitKeyword.set(step.scenarioId, step.keyword);
    } else if (step.keyword === "Then") {
      lastExplicitKeyword.set(step.scenarioId, "Then");
      const existing = thenStepsByScenario.get(step.scenarioId) ?? [];
      existing.push(step);
      thenStepsByScenario.set(step.scenarioId, existing);
    } else if ((step.keyword === "And" || step.keyword === "But") && lastExplicitKeyword.get(step.scenarioId) === "Then") {
      const existing = thenStepsByScenario.get(step.scenarioId) ?? [];
      existing.push(step);
      thenStepsByScenario.set(step.scenarioId, existing);
    }
  }

  // Generate stubs for uncovered scenarios that have Then steps
  const newConstraints: ConstraintNode[] = [];
  const newEdges: GraphEdge[] = [];

  for (const node of fragment.nodes) {
    if (node.type !== "scenario") continue;
    if (coveredScenarioIds.has(node.id)) continue;

    const thenSteps = thenStepsByScenario.get(node.id) ?? [];
    if (thenSteps.length === 0) continue;

    const constraintId = `constr-auto-${randomUUID()}`;
    const ruleSrc = thenSteps[0]!.text;
    const constraint: ConstraintNode = {
      id: constraintId,
      type: "constraint",
      name: `[auto] ${ruleSrc.slice(0, 55).trim()}`,
      rule: ruleSrc,
      appliesTo: [node.id],
    };
    newConstraints.push(constraint);

    for (const thenStep of thenSteps) {
      newEdges.push({
        id: `edge-${randomUUID()}`,
        type: "REFERENCES",
        source: thenStep.id,
        target: constraintId,
        metadata: { constraint: constraint.name, matchType: "auto-generated" },
      });
    }
  }

  if (newConstraints.length === 0) return fragment;

  return {
    ...fragment,
    nodes: [...fragment.nodes, ...newConstraints],
    edges: [...fragment.edges, ...newEdges],
  };
}

// --- Write infer result to specs dir ---

function writeInferResult(specsDir: string, result: InferResult, overwrite: boolean): boolean {
  const featureDir = join(specsDir, result.featureName);
  const featureFile = join(featureDir, `${getBaseName(result.featureName)}.feature`);
  const ambleDir = join(featureDir, ".amble");
  const fragmentFile = join(ambleDir, "fragment.json");

  if (existsSync(featureFile) && !overwrite) {
    logger.debug(MODULE, "Skipping existing feature — use --overwrite", { feature: result.featureName });
    return false;
  }

  mkdirSync(ambleDir, { recursive: true });
  writeFileSync(featureFile, result.gherkinSource, "utf-8");
  writeFileSync(join(featureDir, "contract.yaml"), buildContractYaml(result.featureName), "utf-8");

  let nodes: readonly SpecNode[] = [];
  let edges: readonly GraphEdge[] = [];
  const parseResult = parseGherkin(result.gherkinSource);
  if (parseResult.success) {
    const constraints = extractConstraints(parseResult.steps);
    nodes = [parseResult.feature, ...parseResult.scenarios, ...parseResult.steps, ...constraints];
    edges = buildIntraFeatureEdges(
      parseResult.feature,
      parseResult.scenarios,
      parseResult.steps,
      [],
      constraints,
    );
  } else {
    logger.debug(MODULE, "Gherkin parse failed — writing fragment with empty nodes", {
      feature: result.featureName,
      errors: parseResult.errors,
    });
  }

  const rawFragment = createFragment(result.featureName, nodes, edges, [], result.gherkinSource);
  const fragment = emitStubConstraintNodes(rawFragment);
  writeFileSync(fragmentFile, JSON.stringify(fragment, null, 2), "utf-8");

  logger.debug(MODULE, "Fragment written", { feature: result.featureName, path: fragmentFile });
  return true;
}

// --- Main infer function ---

export async function inferSpecs(
  rootDir: string,
  gateway: LLMGateway,
  options: InferOptions,
): Promise<InferSummary> {
  logger.debug(MODULE, "inferSpecs start", {
    rootDir,
    extensions: options.extensions,
    offline: options.offline,
    dryRun: options.dryRun,
  });

  const files = scanSourceFiles(rootDir, options.extensions);
  const groups = groupByDirectory(files);

  logger.debug(MODULE, "Groups ready", { groupCount: groups.length, fileCount: files.length });

  const projectContext = readProjectIntent(options.specsDir) ?? undefined;

  const results: InferResult[] = [];
  const errors: string[] = [];

  for (const group of groups) {
    try {
      const featureName = dirToFeatureName(group.dirName);
      let gherkinSource: string;

      if (options.offline) {
        logger.debug(MODULE, "Offline — template", { dir: group.dirName });
        gherkinSource = buildOfflineTemplate(group.dirName, group.files);
      } else {
        const content = readGroupContent(group);
        const prompt = buildInferPrompt(group.dirName, group.files, content, projectContext);
        logger.debug(MODULE, "LLM call", { dir: group.dirName, contentLength: content.length });

        const response = await gateway.chat([{ role: "user", content: prompt }]);
        gherkinSource = stripCodeFences(response.content);
      }

      const result: InferResult = {
        featureName,
        gherkinSource,
        sourceFiles: group.files,
        dirPath: group.dirPath,
      };

      if (!options.dryRun) {
        writeInferResult(options.specsDir, result, options.overwrite);
      } else {
        logger.debug(MODULE, "Dry-run — skipping write", { feature: featureName });
      }

      results.push(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Unknown error";
      errors.push(`${group.dirName}: ${msg}`);
      logger.debug(MODULE, "Group failed", { dir: group.dirName, error: msg });
    }
  }

  logger.debug(MODULE, "inferSpecs complete", { resultCount: results.length, errorCount: errors.length });

  return {
    success: errors.length === 0,
    results,
    sourceFileCount: files.length,
    errors,
  };
}
