/**
 * Structured diagnostic logger for AMBLE library code.
 *
 * PURPOSE:
 *   CLI commands use console.log/console.error for user-facing output.
 *   Library modules (core/, parser/, storage/) use this logger so that
 *   internal diagnostics never leak into normal CLI output, but can be
 *   surfaced on demand for debugging.
 *
 * USAGE:
 *   import { logger } from "../../utils/logger.js";
 *   logger.debug("govern/classifier", "Classifying feature", { feature: "auth" });
 *
 * ACTIVATION:
 *   AMBLE_DEBUG=1        → debug + warn + error
 *   AMBLE_DEBUG=verbose  → all levels (very noisy)
 *   (unset)              → warn + error only
 *
 * OUTPUT:
 *   Always written to stderr (never stdout, which belongs to CLI output).
 *   Format: [HH:MM:SS.mmm] [LEVEL] [module] message {data}
 */

const DEBUG_LEVEL = process.env["AMBLE_DEBUG"];
const isDebug = DEBUG_LEVEL === "1" || DEBUG_LEVEL === "true" || DEBUG_LEVEL === "verbose";
const isVerbose = DEBUG_LEVEL === "verbose";

/** Minimal logger interface — keeps library code testable via injection if needed */
export interface Logger {
  /** Diagnostic info useful during development (requires AMBLE_DEBUG=1) */
  debug(module: string, message: string, data?: Record<string, unknown>): void;
  /** Highly detailed tracing — step-by-step algorithm output (requires AMBLE_DEBUG=verbose) */
  verbose(module: string, message: string, data?: Record<string, unknown>): void;
  /** Non-fatal issues that callers should be aware of — always shown */
  warn(module: string, message: string, data?: Record<string, unknown>): void;
  /** Fatal/unexpected failures — always shown */
  error(module: string, message: string, data?: Record<string, unknown>): void;
}

function formatLine(
  level: string,
  module: string,
  message: string,
  data?: Record<string, unknown>,
): string {
  const ts = new Date().toISOString().slice(11, 23); // HH:MM:SS.mmm
  const base = `[${ts}] [${level.padEnd(3)}] [${module}] ${message}`;
  if (data && Object.keys(data).length > 0) {
    return `${base} ${JSON.stringify(data)}`;
  }
  return base;
}

function createLogger(): Logger {
  return {
    debug(module, message, data) {
      if (isDebug) {
        process.stderr.write(formatLine("DBG", module, message, data) + "\n");
      }
    },
    verbose(module, message, data) {
      if (isVerbose) {
        process.stderr.write(formatLine("VRB", module, message, data) + "\n");
      }
    },
    warn(module, message, data) {
      process.stderr.write(formatLine("WRN", module, message, data) + "\n");
    },
    error(module, message, data) {
      process.stderr.write(formatLine("ERR", module, message, data) + "\n");
    },
  };
}

/** Singleton logger instance — import this in all library modules */
export const logger: Logger = createLogger();
