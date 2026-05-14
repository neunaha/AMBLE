import { describe, it, expect } from "vitest";
import { runVerificationPipeline } from "../src/core/verify/pipeline.js";
import { PRESETS } from "../src/core/verify/presets.js";
import type { VerifierConfig } from "../src/core/verify/pipeline.js";

// ---------------------------------------------------------------------------
// Helpers — mock commands using node -e or echo instead of real tools
// ---------------------------------------------------------------------------

const EXIT0: VerifierConfig = {
  name: "pass",
  tool: "custom",
  command: "node",
  args: ["-e", "process.exit(0)"],
  timeoutMs: 5000,
};

const EXIT1: VerifierConfig = {
  name: "fail",
  tool: "custom",
  command: "node",
  args: ["-e", "process.exit(1)"],
  timeoutMs: 5000,
};

const PRINT_ERROR: VerifierConfig = {
  name: "err-output",
  tool: "custom",
  command: "node",
  args: ["-e", "process.stdout.write('error: something broke\\n'); process.exit(1)"],
  timeoutMs: 5000,
};

const PRINT_WARNING: VerifierConfig = {
  name: "warn-output",
  tool: "custom",
  command: "node",
  args: ["-e", "process.stdout.write('warning: something mild\\n'); process.exit(0)"],
  timeoutMs: 5000,
};

const SLOW: VerifierConfig = {
  name: "slow",
  tool: "custom",
  command: "node",
  args: ["-e", "setTimeout(() => process.exit(0), 60)"],
  timeoutMs: 5000,
};

const TIMEOUT: VerifierConfig = {
  name: "timeout",
  tool: "custom",
  command: "node",
  args: ["-e", "setTimeout(() => process.exit(0), 2000)"],
  timeoutMs: 100, // 100ms kill threshold — will time out before 2s process exits
};

// ---------------------------------------------------------------------------
// runVerificationPipeline — core behaviour
// ---------------------------------------------------------------------------

describe("runVerificationPipeline", () => {
  it("single passing verifier → report passed = true", async () => {
    const report = await runVerificationPipeline([EXIT0], "Standard");
    expect(report.passed).toBe(true);
    expect(report.results).toHaveLength(1);
    expect(report.results[0]!.passed).toBe(true);
    expect(report.results[0]!.exitCode).toBe(0);
  });

  it("single failing verifier → report passed = false", async () => {
    const report = await runVerificationPipeline([EXIT1], "Standard");
    expect(report.passed).toBe(false);
    expect(report.results[0]!.passed).toBe(false);
    expect(report.results[0]!.exitCode).toBe(1);
  });

  it("mixed verifiers → fails when any one fails", async () => {
    const report = await runVerificationPipeline([EXIT0, EXIT1, EXIT0], "Important");
    expect(report.passed).toBe(false);
    expect(report.results[0]!.passed).toBe(true);
    expect(report.results[1]!.passed).toBe(false);
    expect(report.results[2]!.passed).toBe(true);
  });

  it("all passing → passed = true", async () => {
    const report = await runVerificationPipeline([EXIT0, EXIT0], "Routine");
    expect(report.passed).toBe(true);
  });

  it("tier is preserved in report", async () => {
    const report = await runVerificationPipeline([EXIT0], "Critical");
    expect(report.tier).toBe("Critical");
  });

  it("parallel execution: two tasks both complete and appear in results", async () => {
    // Structural test: verify Promise.all returns results for every config.
    // Both configs complete even when run together.
    const report = await runVerificationPipeline([SLOW, EXIT0], "Standard");
    expect(report.results).toHaveLength(2);
    expect(report.results[0]!.name).toBe("slow");
    expect(report.results[1]!.name).toBe("pass");
    expect(report.passed).toBe(true);
  });

  it("timeout handling: timed-out verifier is treated as failure, not hang", async () => {
    const start = Date.now();
    const report = await runVerificationPipeline([TIMEOUT], "Standard");
    const elapsed = Date.now() - start;
    expect(report.passed).toBe(false);
    expect(elapsed).toBeLessThan(1000); // completes well within 1s despite 10s process
    const finding = report.results[0]!.findings[0];
    expect(finding?.message).toMatch(/timed out/i);
  });

  it("empty config list → passed = true with 0 results", async () => {
    const report = await runVerificationPipeline([], "Standard");
    expect(report.passed).toBe(true);
    expect(report.results).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Finding extraction
// ---------------------------------------------------------------------------

describe("finding extraction — generic patterns", () => {
  it("error line in stdout → extracted as error finding", async () => {
    const report = await runVerificationPipeline([PRINT_ERROR], "Standard");
    const findings = report.results[0]!.findings;
    expect(findings.some(f => f.severity === "error")).toBe(true);
  });

  it("warning line in stdout → extracted as warning finding", async () => {
    const report = await runVerificationPipeline([PRINT_WARNING], "Standard");
    const findings = report.results[0]!.findings;
    expect(findings.some(f => f.severity === "warning")).toBe(true);
  });
});

describe("finding extraction — ESLint JSON", () => {
  it("parses ESLint JSON format and extracts findings", async () => {
    const eslintOutput = JSON.stringify([
      {
        filePath: "src/auth/login.ts",
        messages: [
          { severity: 2, message: "'token' is defined but never used", ruleId: "no-unused-vars", line: 45 },
          { severity: 1, message: "Unexpected any.", ruleId: "@typescript-eslint/no-explicit-any", line: 67 },
        ],
      },
    ]);
    const config: VerifierConfig = {
      name: "eslint",
      tool: "eslint",
      command: "node",
      args: ["-e", `process.stdout.write(${JSON.stringify(eslintOutput)}); process.exit(1)`],
      timeoutMs: 5000,
    };
    const report = await runVerificationPipeline([config], "Standard");
    const findings = report.results[0]!.findings;
    expect(findings).toHaveLength(2);
    expect(findings[0]!.severity).toBe("error");
    expect(findings[0]!.file).toBe("src/auth/login.ts");
    expect(findings[0]!.line).toBe(45);
    expect(findings[1]!.severity).toBe("warning");
  });
});

describe("finding extraction — TypeScript errors", () => {
  it("parses TS error pattern with file and line", async () => {
    const tsOut = "src/foo.ts(42,5): error TS2322: Type 'number' is not assignable to type 'string'.";
    const config: VerifierConfig = {
      name: "typecheck",
      tool: "typescript",
      command: "node",
      args: ["-e", `process.stdout.write(${JSON.stringify(tsOut)}); process.exit(1)`],
      timeoutMs: 5000,
    };
    const report = await runVerificationPipeline([config], "Standard");
    const findings = report.results[0]!.findings;
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe("error");
    expect(findings[0]!.file).toBe("src/foo.ts");
    expect(findings[0]!.line).toBe(42);
    expect(findings[0]!.message).toContain("not assignable");
  });
});

// ---------------------------------------------------------------------------
// Report aggregation
// ---------------------------------------------------------------------------

describe("VerificationReport aggregation", () => {
  it("totalFindings = sum of all findings across all verifiers", async () => {
    const report = await runVerificationPipeline([PRINT_ERROR, PRINT_WARNING], "Standard");
    expect(report.totalFindings).toBe(report.errorCount + report.warningCount);
  });

  it("errorCount and warningCount split correctly", async () => {
    const config: VerifierConfig = {
      name: "mixed",
      tool: "custom",
      command: "node",
      args: ["-e", "process.stdout.write('error: e1\\nwarning: w1\\nwarning: w2\\n'); process.exit(1)"],
      timeoutMs: 5000,
    };
    const report = await runVerificationPipeline([config], "Standard");
    expect(report.errorCount).toBe(1);
    expect(report.warningCount).toBe(2);
  });

  it("durationMs is set on report", async () => {
    const report = await runVerificationPipeline([EXIT0], "Standard");
    expect(report.durationMs).toBeGreaterThanOrEqual(0);
  });
});

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

describe("PRESETS", () => {
  it("typescript preset has exactly 3 verifiers", () => {
    expect(PRESETS["typescript"]!.verifiers).toHaveLength(3);
  });

  it("typescript preset verifier names are typecheck, lint, tests", () => {
    const names = PRESETS["typescript"]!.verifiers.map(v => v.name);
    expect(names).toContain("typecheck");
    expect(names).toContain("lint");
    expect(names).toContain("tests");
  });

  it("minimal preset has exactly 1 verifier", () => {
    expect(PRESETS["minimal"]!.verifiers).toHaveLength(1);
  });

  it("javascript preset has 2 verifiers", () => {
    expect(PRESETS["javascript"]!.verifiers).toHaveLength(2);
  });

  it("all presets have non-empty descriptions", () => {
    for (const preset of Object.values(PRESETS)) {
      expect(preset.description.length).toBeGreaterThan(0);
    }
  });
});
