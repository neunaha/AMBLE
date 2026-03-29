/**
 * Interface Extractor — detects API endpoints and interface references from step text.
 * Patterns: HTTP methods + paths, endpoint URLs, API calls.
 */

import type { StepNode, InterfaceNode } from "../core/interfaces/index.js";

let interfaceCounter = 0;

function nextInterfaceId(): string {
  interfaceCounter++;
  return `iface-${interfaceCounter.toString().padStart(4, "0")}`;
}

export function resetInterfaceCounter(): void {
  interfaceCounter = 0;
}

// Match: "POST /api/auth/login", "GET /users", "a DELETE request to /api/items/123"
const API_PATTERN = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b\s+(?:request\s+(?:to|is\s+sent\s+to)\s+)?([/][a-zA-Z0-9/_{}.-]+)/gi;

// Match: "/api/something" without HTTP method
const PATH_PATTERN = /\b(\/api\/[a-zA-Z0-9/_{}.-]+)/gi;

export function extractInterfaces(steps: readonly StepNode[]): readonly InterfaceNode[] {
  const seen = new Map<string, InterfaceNode>();

  for (const step of steps) {
    const text = step.text;

    // Try HTTP method + path first
    API_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = API_PATTERN.exec(text)) !== null) {
      const method = match[1]!.toUpperCase();
      const path = match[2]!;
      const key = `${method} ${path}`;

      if (!seen.has(key)) {
        seen.set(key, {
          id: nextInterfaceId(),
          type: "interface",
          name: key,
          method,
          path,
        });
      }
    }

    // Fallback: path without method
    PATH_PATTERN.lastIndex = 0;
    while ((match = PATH_PATTERN.exec(text)) !== null) {
      const path = match[1]!;
      if (!seen.has(path)) {
        seen.set(path, {
          id: nextInterfaceId(),
          type: "interface",
          name: path,
          path,
        });
      }
    }
  }

  return [...seen.values()];
}
