import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readProjectIntent } from "../src/core/generate/intent.js";

describe("readProjectIntent", () => {
  let tmpDir: string;
  let specsDir: string;
  let ambleDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "amble-intent-test-"));
    specsDir = join(tmpDir, "specs");
    ambleDir = join(specsDir, ".amble");
    mkdirSync(ambleDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns null when intent.md does not exist", () => {
    expect(readProjectIntent(specsDir)).toBeNull();
  });

  it("returns content with heading stripped", () => {
    writeFileSync(
      join(ambleDir, "intent.md"),
      [
        "# Minimum Viable Intent",
        "",
        "**Project:** my-app",
        "**Problem:** Track deliveries in real time",
        "**Users:** Logistics operators",
      ].join("\n"),
      "utf-8",
    );

    const result = readProjectIntent(specsDir);
    expect(result).not.toBeNull();
    expect(result).toContain("**Project:** my-app");
    expect(result).toContain("Track deliveries in real time");
    expect(result).not.toContain("# Minimum Viable Intent");
  });

  it("truncates content exceeding 2000 chars and appends ellipsis", () => {
    const longContent = "A".repeat(2500);
    writeFileSync(
      join(ambleDir, "intent.md"),
      `# Minimum Viable Intent\n\n${longContent}`,
      "utf-8",
    );

    const result = readProjectIntent(specsDir);
    expect(result).not.toBeNull();
    expect(result!.length).toBeLessThanOrEqual(2001); // 2000 chars + "…"
    expect(result!.endsWith("…")).toBe(true);
  });

  it("returns null for empty content after stripping heading", () => {
    writeFileSync(
      join(ambleDir, "intent.md"),
      "# Minimum Viable Intent\n\n   \n",
      "utf-8",
    );

    expect(readProjectIntent(specsDir)).toBeNull();
  });

  it("handles intent.md without the standard heading", () => {
    writeFileSync(
      join(ambleDir, "intent.md"),
      "This is freeform intent text without a heading.",
      "utf-8",
    );

    const result = readProjectIntent(specsDir);
    expect(result).toBe("This is freeform intent text without a heading.");
  });

  it("returns null for heading-only stub (as written by non-interactive init)", () => {
    writeFileSync(
      join(ambleDir, "intent.md"),
      "# Minimum Viable Intent\n",
      "utf-8",
    );

    expect(readProjectIntent(specsDir)).toBeNull();
  });
});
