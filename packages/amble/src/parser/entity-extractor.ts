/**
 * Entity Extractor — extracts domain entity names from parsed steps.
 * Uses pattern matching on step text to identify domain objects.
 */

import { randomUUID } from "node:crypto";
import type { StepNode, EntityNode } from "../core/interfaces/index.js";

function nextEntityId(): string {
  return `ent-${randomUUID()}`;
}

// Kept for backwards compatibility — no longer needed with UUID-based IDs
export function resetEntityCounter(): void {}

/**
 * Common domain entity patterns in BDD steps.
 * Matches: "a user", "the order", "an invoice", "session token", etc.
 */
const ENTITY_PATTERNS = [
  /(?:a|an|the)\s+(\w+(?:\s+\w+)?)/gi,            // "a user", "the session token"
  /(?:given|when|then)\s+(?:a|an|the)\s+(\w+)/gi,  // "Given a user"
  /(\w+)\s+is\s+(?:created|updated|deleted|returned|shown|displayed)/gi, // "token is returned"
  /(?:creates?|updates?|deletes?|returns?)\s+(?:a|an|the)?\s*(\w+)/gi,   // "returns token"
];

/**
 * Words to exclude from entity detection (too generic).
 */
const STOP_WORDS = new Set([
  "error", "message", "result", "response", "request", "value",
  "step", "action", "test", "example", "scenario", "feature",
  "time", "times", "hour", "hours", "minute", "minutes", "second", "seconds",
  "true", "false", "null", "undefined",
  "it", "they", "them", "this", "that",
]);

export function extractEntities(steps: readonly StepNode[]): readonly EntityNode[] {
  const entityMap = new Map<string, { refs: Set<string> }>();

  for (const step of steps) {
    const text = step.text.toLowerCase();

    for (const pattern of ENTITY_PATTERNS) {
      // Reset regex lastIndex for each step
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = pattern.exec(text)) !== null) {
        const raw = match[1]?.trim();
        if (!raw || raw.length < 2) continue;

        const name = raw.toLowerCase();
        if (STOP_WORDS.has(name)) continue;
        if (name.split(" ").every((w) => STOP_WORDS.has(w))) continue;

        const existing = entityMap.get(name);
        if (existing) {
          existing.refs.add(step.scenarioId);
        } else {
          entityMap.set(name, { refs: new Set([step.scenarioId]) });
        }
      }
    }
  }

  const entities: EntityNode[] = [];
  for (const [name, data] of entityMap) {
    entities.push({
      id: nextEntityId(),
      type: "entity",
      name,
      references: [...data.refs],
    });
  }

  return entities;
}
