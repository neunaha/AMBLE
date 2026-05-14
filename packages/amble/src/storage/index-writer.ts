/**
 * Index Writer — writes/reads specs/.amble/index.json feature registry.
 * This is a computed index; rebuilding it from fragments is always possible.
 */

import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";

interface IndexFile {
  readonly schema_version: 1;
  readonly features: readonly string[];
  readonly nodeCount?: number;
  readonly edgeCount?: number;
  readonly updatedAt: string;
}

export interface IndexStats {
  readonly nodeCount?: number;
  readonly edgeCount?: number;
}

function indexPath(specsDir: string): string {
  return join(specsDir, ".amble", "index.json");
}

export function writeIndex(
  specsDir: string,
  features: readonly string[],
  stats?: IndexStats,
): void {
  const ambleDir = join(specsDir, ".amble");
  mkdirSync(ambleDir, { recursive: true });

  const content: IndexFile = {
    schema_version: 1,
    features: [...features],
    ...(stats?.nodeCount !== undefined ? { nodeCount: stats.nodeCount } : {}),
    ...(stats?.edgeCount !== undefined ? { edgeCount: stats.edgeCount } : {}),
    updatedAt: new Date().toISOString(),
  };

  writeFileSync(indexPath(specsDir), JSON.stringify(content, null, 2), "utf-8");
}

export function readIndex(specsDir: string): readonly string[] {
  const path = indexPath(specsDir);
  if (!existsSync(path)) return [];

  try {
    const raw = JSON.parse(readFileSync(path, "utf-8")) as IndexFile;
    return raw.features ?? [];
  } catch {
    return [];
  }
}

export function readIndexStats(specsDir: string): (IndexStats & { exists: true }) | { exists: false } {
  const path = indexPath(specsDir);
  if (!existsSync(path)) return { exists: false };

  try {
    const raw = JSON.parse(readFileSync(path, "utf-8")) as IndexFile;
    return { exists: true, nodeCount: raw.nodeCount, edgeCount: raw.edgeCount };
  } catch {
    return { exists: false };
  }
}
