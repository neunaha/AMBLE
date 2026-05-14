/**
 * Verification Presets — built-in VerifierConfig bundles for common project types.
 *
 * typescript  — tsc --noEmit + ESLint JSON + vitest run  (TypeScript projects)
 * javascript  — ESLint + vitest run                      (JS-only projects)
 * minimal     — tsc --noEmit only                        (quick type-safety gate)
 *
 * Presets are selected automatically by amble verify based on the presence of
 * tsconfig.json in the project root, or overridden with --preset <name>.
 */

import type { VerifierConfig } from "./pipeline.js";

export interface VerifyPreset {
  readonly name: string;
  readonly description: string;
  readonly verifiers: readonly VerifierConfig[];
}

/** Built-in verifier presets keyed by preset name (typescript | javascript | minimal). */
export const PRESETS: Record<string, VerifyPreset> = {
  typescript: {
    name: "typescript",
    description: "TypeScript + ESLint + tests",
    verifiers: [
      { name: "typecheck", tool: "typescript", command: "npx", args: ["tsc", "--noEmit"], timeoutMs: 120_000 },
      { name: "lint", tool: "eslint", command: "npx", args: ["eslint", "--format", "json", "."], timeoutMs: 60_000 },
      { name: "tests", tool: "tests", command: "npx", args: ["vitest", "run"], timeoutMs: 120_000 },
    ],
  },
  javascript: {
    name: "javascript",
    description: "ESLint + tests",
    verifiers: [
      { name: "lint", tool: "eslint", command: "npx", args: ["eslint", "."], timeoutMs: 60_000 },
      { name: "tests", tool: "tests", command: "npx", args: ["vitest", "run"], timeoutMs: 120_000 },
    ],
  },
  minimal: {
    name: "minimal",
    description: "TypeScript check only",
    verifiers: [
      { name: "typecheck", tool: "typescript", command: "npx", args: ["tsc", "--noEmit"], timeoutMs: 120_000 },
    ],
  },
};
