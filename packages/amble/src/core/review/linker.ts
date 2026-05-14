/**
 * Linker — links a source file path to a spec feature via graph query.
 */

import { basename, extname } from "node:path";
import { readIndex } from "../../storage/index-writer.js";
import { readFragment } from "../../storage/fragment-reader.js";
import { createSpecGraphBuilder } from "../graph/spec-graph.js";
import type { SpecFragment, SpecNode } from "../interfaces/index.js";
import { logger } from "../../utils/logger.js";

const MODULE = "core/review/linker";

export function toSlug(filePath: string): string {
  const ext = extname(filePath);
  const name = basename(filePath, ext);
  const slug = name
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  logger.verbose(MODULE, "File slug computed", { file: filePath, slug });
  return slug;
}

function isFeatureNode(node: SpecNode): node is SpecNode & { name: string } {
  return node.type === "feature" && "name" in node;
}

export async function linkFileToSpec(
  filePath: string,
  specsDir: string,
): Promise<{ fragment: SpecFragment; feature: string } | null> {
  const slug = toSlug(filePath);
  const featureNames = readIndex(specsDir);

  if (featureNames.length === 0) {
    logger.debug(MODULE, "No projectRoot — skipping spec link", { file: filePath });
    return null;
  }

  const fragmentMap = new Map<string, SpecFragment>();
  const builder = createSpecGraphBuilder();

  for (const name of featureNames) {
    try {
      const fragment = readFragment(specsDir, name);
      fragmentMap.set(name, fragment);
      builder.addFragment(fragment);
    } catch {
      // Skip missing/invalid fragments silently
    }
  }

  const graph = builder.build();
  const result = graph.queryByModule(slug);

  if (result.nodes.length === 0) {
    logger.debug(MODULE, "No spec found for file", { file: filePath, slug });
    return null;
  }

  const featureNode = result.nodes.find(isFeatureNode);
  if (!featureNode) return null;

  const featureName = (featureNode as { name: string }).name;

  // fragmentMap is keyed by directory name; fragment.feature equals that name
  for (const [dirName, fragment] of fragmentMap) {
    if (fragment.feature === featureName || dirName === featureName) {
      logger.debug(MODULE, "Spec linked", { file: filePath, slug, feature: featureName, nodes: fragment.nodes.length });
      return { fragment, feature: dirName };
    }
  }

  return null;
}
