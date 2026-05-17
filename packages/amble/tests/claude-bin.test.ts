import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { resolveClaudeBin } from "../src/core/llm/claude-bin.js";

describe("resolveClaudeBin", () => {
  let tmpDir: string;
  let specsDir: string;
  let ambleDir: string;
  let savedEnv: string | undefined;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "amble-bin-test-"));
    specsDir = join(tmpDir, "specs");
    ambleDir = join(specsDir, ".amble");
    mkdirSync(ambleDir, { recursive: true });
    savedEnv = process.env.AMBLE_CLAUDE_BIN;
    delete process.env.AMBLE_CLAUDE_BIN;
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
    if (savedEnv === undefined) {
      delete process.env.AMBLE_CLAUDE_BIN;
    } else {
      process.env.AMBLE_CLAUDE_BIN = savedEnv;
    }
  });

  it("returns default 'claude' when no file, no env, no specsDir", () => {
    const result = resolveClaudeBin();
    expect(result).toEqual({ bin: "claude", source: "default" });
  });

  it("returns default 'claude' when file missing and env unset", () => {
    const result = resolveClaudeBin(specsDir);
    expect(result).toEqual({ bin: "claude", source: "default" });
  });

  it("returns env value when file missing and AMBLE_CLAUDE_BIN set", () => {
    process.env.AMBLE_CLAUDE_BIN = "claude-neu";
    const result = resolveClaudeBin(specsDir);
    expect(result).toEqual({ bin: "claude-neu", source: "env" });
  });

  it("returns env value when no specsDir passed and env set", () => {
    process.env.AMBLE_CLAUDE_BIN = "claude-work";
    const result = resolveClaudeBin();
    expect(result).toEqual({ bin: "claude-work", source: "env" });
  });

  it("returns file value when claude-bin file exists", () => {
    writeFileSync(join(ambleDir, "claude-bin"), "claude-neu\n", "utf-8");
    const result = resolveClaudeBin(specsDir);
    expect(result).toEqual({ bin: "claude-neu", source: "file" });
  });

  it("file wins over env when both are set", () => {
    process.env.AMBLE_CLAUDE_BIN = "from-env";
    writeFileSync(join(ambleDir, "claude-bin"), "from-file\n", "utf-8");
    const result = resolveClaudeBin(specsDir);
    expect(result).toEqual({ bin: "from-file", source: "file" });
  });

  it("trims leading and trailing whitespace from file content", () => {
    writeFileSync(join(ambleDir, "claude-bin"), "  claude-neu  \n\n", "utf-8");
    const result = resolveClaudeBin(specsDir);
    expect(result).toEqual({ bin: "claude-neu", source: "file" });
  });

  it("trims env value", () => {
    process.env.AMBLE_CLAUDE_BIN = "  claude-neu  ";
    const result = resolveClaudeBin();
    expect(result).toEqual({ bin: "claude-neu", source: "env" });
  });

  it("falls through to env when file exists but is empty", () => {
    process.env.AMBLE_CLAUDE_BIN = "claude-fallback";
    writeFileSync(join(ambleDir, "claude-bin"), "", "utf-8");
    const result = resolveClaudeBin(specsDir);
    expect(result).toEqual({ bin: "claude-fallback", source: "env" });
  });

  it("falls through to default when file is whitespace-only and env unset", () => {
    writeFileSync(join(ambleDir, "claude-bin"), "   \n\n   ", "utf-8");
    const result = resolveClaudeBin(specsDir);
    expect(result).toEqual({ bin: "claude", source: "default" });
  });

  it("falls through to default when env value is empty string", () => {
    process.env.AMBLE_CLAUDE_BIN = "";
    const result = resolveClaudeBin();
    expect(result).toEqual({ bin: "claude", source: "default" });
  });

  it("ignores file when specsDir does not exist on disk", () => {
    process.env.AMBLE_CLAUDE_BIN = "claude-env";
    const result = resolveClaudeBin(join(tmpDir, "nonexistent-specs"));
    expect(result).toEqual({ bin: "claude-env", source: "env" });
  });
});
