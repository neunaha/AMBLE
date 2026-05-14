/**
 * Cross-Refs Writer — writes/reads specs/.amble/cross-refs.json.
 * This file is a computed index of cross-feature edges.
 * It can be deleted and rebuilt from fragments without data loss.
 */

import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import type { GraphEdge } from "../core/interfaces/index.js";

interface CrossRefsFile {
  readonly schema_version: 1;
  readonly edges: readonly GraphEdge[];
}

function crossRefsPath(specsDir: string): string {
  return join(specsDir, ".amble", "cross-refs.json");
}

export function writeCrossRefs(specsDir: string, edges: readonly GraphEdge[]): void {
  const ambleDir = join(specsDir, ".amble");
  mkdirSync(ambleDir, { recursive: true });

  const content: CrossRefsFile = {
    schema_version: 1,
    edges: [...edges],
  };

  writeFileSync(crossRefsPath(specsDir), JSON.stringify(content, null, 2), "utf-8");
}

export function readCrossRefs(specsDir: string): readonly GraphEdge[] {
  const path = crossRefsPath(specsDir);
  if (!existsSync(path)) return [];

  try {
    const raw = JSON.parse(readFileSync(path, "utf-8")) as CrossRefsFile;
    return raw.edges ?? [];
  } catch {
    return [];
  }
}
