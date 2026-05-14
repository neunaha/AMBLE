/**
 * Audit Logger — append-only JSONL event log at <projectRoot>/.amble/audit.jsonl.
 *
 * Design constraints:
 * - log() is fire-and-forget: write failures are swallowed silently so they
 *   never crash the calling operation.
 * - readAll() skips malformed lines so a corrupt entry doesn't break dashboards.
 * - All path operations require projectRoot; throws at construction if absent.
 */

import { appendFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type OperationType =
  | "spec.generate"
  | "spec.validate"
  | "graph.rebuild"
  | "classify"
  | "review";

export interface AuditEvent {
  readonly timestamp: string;
  readonly operation: OperationType;
  readonly feature?: string;
  readonly file?: string;
  readonly duration_ms: number;
  readonly success: boolean;
  readonly metadata: Record<string, unknown>;
}

export interface AuditLogger {
  log(event: Omit<AuditEvent, "timestamp">): void;
  readAll(): readonly AuditEvent[];
  readSince(daysAgo: number): readonly AuditEvent[];
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function auditPath(projectRoot: string): string {
  return join(projectRoot, ".amble", "audit.jsonl");
}

function auditDir(projectRoot: string): string {
  return join(projectRoot, ".amble");
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

export function createAuditLogger(projectRoot: string): AuditLogger {
  if (projectRoot === undefined || projectRoot === null) {
    throw new Error("createAuditLogger: projectRoot is required");
  }

  return {
    log(event: Omit<AuditEvent, "timestamp">): void {
      try {
        mkdirSync(auditDir(projectRoot), { recursive: true });
        const record: AuditEvent = {
          timestamp: new Date().toISOString(),
          ...event,
        };
        appendFileSync(auditPath(projectRoot), JSON.stringify(record) + "\n", "utf-8");
      } catch {
        // Fire-and-forget: never crash the calling operation
      }
    },

    readAll(): readonly AuditEvent[] {
      const path = auditPath(projectRoot);
      if (!existsSync(path)) return [];

      let raw: string;
      try {
        raw = readFileSync(path, "utf-8") as string;
      } catch {
        return [];
      }

      const events: AuditEvent[] = [];
      for (const line of raw.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          events.push(JSON.parse(trimmed) as AuditEvent);
        } catch {
          // Skip malformed lines
        }
      }
      return events;
    },

    readSince(daysAgo: number): readonly AuditEvent[] {
      const all = this.readAll();
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - daysAgo);
      cutoff.setHours(0, 0, 0, 0);
      return all.filter((e) => new Date(e.timestamp) >= cutoff);
    },
  };
}
