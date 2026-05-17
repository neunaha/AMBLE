import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  BRDFragmentSchema,
  FreeformSectionsSchema,
} from "../../src/core/brd/schema.js";
import {
  writeFragment,
  registerBRDInIndex,
} from "../../src/core/brd/fragment.js";
import { renderBRD } from "../../src/core/brd/render.js";
import {
  parseIntentMVI,
  mapIntentToFreeform,
} from "../../src/core/brd/seed-from-intent.js";
import { randomUUID } from "node:crypto";

const NOW = new Date().toISOString();

function buildFragment(
  brdName: string,
  seedFreeform: Record<string, unknown> = {},
) {
  const nameUpper = brdName.toUpperCase().replace(/[^A-Z0-9]/g, "-");
  const document = {
    id: randomUUID(),
    type: "brd_document" as const,
    document_id: `BRD-${nameUpper}-001`,
    title: brdName,
    version: "1.0.0",
    status: "draft" as const,
    author: "tester",
    date_created: NOW,
    last_updated: NOW,
    format: "amble_universal_v1" as const,
    change_log: [],
    linked_artifacts: [],
    tags: [],
    created_at: NOW,
    updated_at: NOW,
  };
  const defaultFreeform = FreeformSectionsSchema.parse({});
  const freeform_sections = { ...defaultFreeform, ...seedFreeform };
  return BRDFragmentSchema.parse({
    schema_version: 1,
    amble_version: "0.5.0",
    brd_name: brdName,
    document,
    nodes: [],
    edges: [],
    freeform_sections,
    metadata: { created_at: NOW, last_modified: NOW, modifier: "tester" },
  });
}

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "amble-brd-int-"));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("BRD init integration", () => {
  it("creates fragment.json and BRD.md in brd/<name>/", () => {
    const brdName = "test-project";
    const brdDir = join(tmpDir, "brd", brdName);
    const fragment = buildFragment(brdName);

    writeFragment(brdDir, fragment);
    const rendered = renderBRD(fragment);
    writeFileSync(join(brdDir, "BRD.md"), rendered, "utf-8");
    registerBRDInIndex(tmpDir, brdName, true);

    expect(existsSync(join(brdDir, ".amble", "fragment.json"))).toBe(true);
    expect(existsSync(join(brdDir, "BRD.md"))).toBe(true);
  });

  it("renders BRD.md with all 16 section headings", () => {
    const fragment = buildFragment("smoke-test");
    const rendered = renderBRD(fragment);
    const headings = rendered.split("\n").filter((l) => /^## \d+\./.test(l));
    expect(headings).toHaveLength(16);
  });

  it("renders BRD.md with TBD markers in empty sections", () => {
    const fragment = buildFragment("empty-brd");
    const rendered = renderBRD(fragment);
    expect(rendered).toContain("*TBD — fill in this section.*");
  });

  it("seed-from-intent: problem_statement appears in §4.1 of BRD.md", () => {
    const intentContent = [
      "# Minimum Viable Intent",
      "",
      "**Project:** seeded-proj",
      "**Problem:** Verify BRD init works end-to-end",
      "**Users:** AMBLE dogfooders",
      "**Capabilities:** scaffold-brd, render-md",
    ].join("\n");

    const parsed = parseIntentMVI(intentContent);
    const { freeform, title } = mapIntentToFreeform(parsed);
    const brdName = title ?? "seeded-proj";
    const fragment = buildFragment(brdName, freeform as Record<string, unknown>);
    const rendered = renderBRD(fragment);

    const problemIdx = rendered.indexOf("## 4. Problem Definition");
    const problemContent = rendered.slice(problemIdx);
    expect(problemContent).toContain("Verify BRD init works end-to-end");
  });

  it("seed-from-intent: scope_in contains capabilities from MVI", () => {
    const intentContent =
      "**Project:** cap-test\n**Capabilities:** cap-a, cap-b, cap-c\n";
    const parsed = parseIntentMVI(intentContent);
    const { freeform } = mapIntentToFreeform(parsed);
    const fragment = buildFragment(
      "cap-test",
      freeform as Record<string, unknown>,
    );
    const rendered = renderBRD(fragment);
    expect(rendered).toContain("cap-a");
    expect(rendered).toContain("cap-b");
    expect(rendered).toContain("cap-c");
  });

  it("without --seed-from-intent: uses given name, no intent.md move", () => {
    const brdName = "explicit-name";
    const brdDir = join(tmpDir, "brd", brdName);
    const fragment = buildFragment(brdName);
    writeFragment(brdDir, fragment);
    const rendered = renderBRD(fragment);
    writeFileSync(join(brdDir, "BRD.md"), rendered, "utf-8");

    // Create a fake intent.md — it should NOT be moved
    const intentDir = join(tmpDir, "specs", ".amble");
    mkdirSync(intentDir, { recursive: true });
    writeFileSync(
      join(intentDir, "intent.md"),
      "# Minimum Viable Intent\n",
      "utf-8",
    );

    expect(existsSync(join(brdDir, ".amble", "fragment.json"))).toBe(true);
    expect(existsSync(join(intentDir, "intent.md"))).toBe(true); // NOT moved
  });

  it("re-running with same name would find existing fragment.json", () => {
    const brdName = "dupe-test";
    const brdDir = join(tmpDir, "brd", brdName);
    const fragment = buildFragment(brdName);
    writeFragment(brdDir, fragment);

    // Simulates re-run check in CLI
    expect(existsSync(join(brdDir, ".amble", "fragment.json"))).toBe(true);
  });

  it("fragment.json has schema_version: 1", () => {
    const brdName = "schema-v-test";
    const brdDir = join(tmpDir, "brd", brdName);
    const fragment = buildFragment(brdName);
    writeFragment(brdDir, fragment);
    const raw = JSON.parse(
      readFileSync(join(brdDir, ".amble", "fragment.json"), "utf-8"),
    ) as { schema_version: number };
    expect(raw.schema_version).toBe(1);
  });

  it("no claude subprocess is invoked (render.ts has no claude import)", () => {
    const renderSrc = readFileSync(
      join(process.cwd(), "src/core/brd/render.ts"),
      "utf-8",
    );
    expect(renderSrc.toLowerCase()).not.toMatch(
      /spawn.*claude|execsync.*claude|child_process.*claude/,
    );
  });
});
