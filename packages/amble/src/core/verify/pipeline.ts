/**
 * Verification Pipeline — runs external tools (ESLint, tsc, test runners, Semgrep)
 * as subprocesses in parallel and aggregates findings into a unified VerificationReport.
 *
 * Design:
 * - Each verifier is a VerifierConfig describing the command + args + timeout.
 * - runVerificationPipeline() spawns all verifiers concurrently via Promise.all.
 * - Never throws — subprocess failures are captured as failed VerifierResult entries.
 * - Finding parsers handle ESLint JSON, TypeScript error lines, Semgrep JSON, and
 *   generic error:/warning: patterns for custom tools.
 */

import { spawn } from "node:child_process";
import { logger } from "../../utils/logger.js";

const MODULE = "core/verify/pipeline";

export type VerificationTool = "eslint" | "typescript" | "tests" | "semgrep" | "custom";

export interface VerifierConfig {
  readonly name: string;
  readonly tool: VerificationTool;
  readonly command: string;
  readonly args?: readonly string[];
  readonly cwd?: string;
  readonly timeoutMs?: number;
}

export interface VerifierResult {
  readonly name: string;
  readonly tool: VerificationTool;
  readonly passed: boolean;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs: number;
  readonly findings: readonly VerifierFinding[];
}

export interface VerifierFinding {
  readonly severity: "error" | "warning" | "info";
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
}

export interface VerificationReport {
  readonly passed: boolean;
  readonly tier: string;
  readonly totalFindings: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly results: readonly VerifierResult[];
  readonly durationMs: number;
}

// ---------------------------------------------------------------------------
// Finding parsers
// ---------------------------------------------------------------------------

interface EslintMessage {
  severity?: number;
  message?: string;
  ruleId?: string;
  line?: number;
}
interface EslintFile {
  filePath?: string;
  messages?: EslintMessage[];
}

function parseEslintFindings(stdout: string): VerifierFinding[] {
  try {
    const parsed = JSON.parse(stdout) as EslintFile[];
    const findings: VerifierFinding[] = [];
    for (const file of parsed) {
      for (const msg of file.messages ?? []) {
        const sev = msg.severity === 2 ? "error" : "warning";
        findings.push({
          severity: sev,
          message: msg.ruleId ? `${msg.ruleId}: ${msg.message ?? ""}` : (msg.message ?? ""),
          file: file.filePath,
          line: typeof msg.line === "number" ? msg.line : undefined,
        });
      }
    }
    return findings;
  } catch {
    return parseGenericFindings(stdout);
  }
}

interface SemgrepResult {
  results?: Array<{
    extra?: { severity?: string; message?: string };
    path?: string;
    start?: { line?: number };
  }>;
}

function parseSemgrepFindings(stdout: string): VerifierFinding[] {
  try {
    const parsed = JSON.parse(stdout) as SemgrepResult;
    return (parsed.results ?? []).map((r) => ({
      severity: (r.extra?.severity?.toLowerCase() === "error" ? "error" : "warning") as "error" | "warning",
      message: r.extra?.message ?? "",
      file: r.path,
      line: r.start?.line,
    }));
  } catch {
    return parseGenericFindings(stdout);
  }
}

const TS_ERROR_RE = /^(.+?)\((\d+),\d+\): error TS\d+: (.+)$/;

function parseTypeScriptFindings(stdout: string): VerifierFinding[] {
  const findings: VerifierFinding[] = [];
  for (const line of stdout.split("\n")) {
    const m = TS_ERROR_RE.exec(line);
    if (m) {
      findings.push({
        severity: "error",
        message: m[3] ?? line,
        file: m[1],
        line: parseInt(m[2] ?? "0", 10),
      });
    }
  }
  return findings;
}

const GENERIC_ERROR_RE = /\berror\b[:\s]/i;
const GENERIC_WARN_RE = /\bwarning\b[:\s]/i;
const TEST_FAIL_RE = /\bFAIL\b|✗|× |FAILED/;

function parseGenericFindings(stdout: string): VerifierFinding[] {
  const findings: VerifierFinding[] = [];
  for (const line of stdout.split("\n")) {
    if (TEST_FAIL_RE.test(line)) {
      findings.push({ severity: "error", message: line.trim() });
    } else if (GENERIC_ERROR_RE.test(line)) {
      findings.push({ severity: "error", message: line.trim() });
    } else if (GENERIC_WARN_RE.test(line)) {
      findings.push({ severity: "warning", message: line.trim() });
    }
  }
  return findings;
}

function extractFindings(tool: VerificationTool, stdout: string): VerifierFinding[] {
  switch (tool) {
    case "eslint": return parseEslintFindings(stdout);
    case "semgrep": return parseSemgrepFindings(stdout);
    case "typescript": return parseTypeScriptFindings(stdout);
    default: return parseGenericFindings(stdout);
  }
}

// ---------------------------------------------------------------------------
// Single verifier runner
// ---------------------------------------------------------------------------

async function runVerifier(config: VerifierConfig): Promise<VerifierResult> {
  const start = Date.now();
  const timeoutMs = config.timeoutMs ?? 60_000;
  logger.debug(MODULE, "Starting verifier", { name: config.name, tool: config.tool, command: config.command });

  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const args = config.args ? [...config.args] : [];
    let child: ReturnType<typeof spawn>;

    try {
      child = spawn(config.command, args, {
        cwd: config.cwd ?? process.cwd(),
        shell: false,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      const durationMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : String(err);
      resolve({
        name: config.name,
        tool: config.tool,
        passed: false,
        exitCode: -1,
        stdout: "",
        stderr: msg,
        durationMs,
        findings: [{ severity: "error", message: `Failed to spawn: ${msg}` }],
      });
      return;
    }

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });

    child.on("close", (code) => {
      clearTimeout(timer);
      const durationMs = Date.now() - start;
      const exitCode = timedOut ? -2 : (code ?? -1);
      const passed = exitCode === 0;
      const findings = timedOut
        ? [{ severity: "error" as const, message: `Verifier timed out after ${timeoutMs}ms` }]
        : extractFindings(config.tool, stdout);

      if (timedOut) {
        logger.warn(MODULE, "Verifier timed out", { name: config.name, timeoutMs });
      } else if (passed) {
        logger.debug(MODULE, "Verifier passed", { name: config.name, exitCode: 0, durationMs, findings: findings.length });
      } else {
        logger.warn(MODULE, "Verifier failed", { name: config.name, exitCode, durationMs, errors: findings.filter((f) => f.severity === "error").length });
      }

      resolve({
        name: config.name,
        tool: config.tool,
        passed,
        exitCode,
        stdout,
        stderr,
        durationMs,
        findings,
      });
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      const durationMs = Date.now() - start;
      resolve({
        name: config.name,
        tool: config.tool,
        passed: false,
        exitCode: -1,
        stdout,
        stderr: err.message,
        durationMs,
        findings: [{ severity: "error", message: err.message }],
      });
    });
  });
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

/**
 * Runs all verifiers in parallel and aggregates into a single VerificationReport.
 * Never throws — subprocess failures are captured as failed VerifierResult entries.
 */
export async function runVerificationPipeline(
  configs: readonly VerifierConfig[],
  tier: string,
): Promise<VerificationReport> {
  const start = Date.now();

  const results = await Promise.all(configs.map(runVerifier));

  let errorCount = 0;
  let warningCount = 0;
  for (const r of results) {
    for (const f of r.findings) {
      if (f.severity === "error") errorCount++;
      else if (f.severity === "warning") warningCount++;
    }
  }

  const report: VerificationReport = {
    passed: results.every((r) => r.passed),
    tier,
    totalFindings: errorCount + warningCount,
    errorCount,
    warningCount,
    results,
    durationMs: Date.now() - start,
  };

  logger.debug(MODULE, "Pipeline complete", { passed: report.passed, verifiers: configs.length, totalFindings: report.totalFindings });
  return report;
}
