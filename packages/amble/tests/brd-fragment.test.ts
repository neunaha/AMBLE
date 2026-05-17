import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  writeFragment,
  readFragment,
  registerBRDInIndex,
} from "../src/core/brd/fragment.js";
import { BRDFragmentSchema, type BRDFragment } from "../src/core/brd/schema.js";

const NOW = new Date().toISOString();

const VALID_DOC = {
  id: "00000000-0000-1000-8000-000000000001",
  type: "brd_document" as const,
  document_id: "BRD-TEST-001",
  title: "Test BRD",
  version: "1.0.0",
  status: "draft" as const,
  author: "Tester",
  date_created: NOW,
  last_updated: NOW,
  format: "amble_universal_v1" as const,
  change_log: [],
  linked_artifacts: [],
  tags: [],
  created_at: NOW,
  updated_at: NOW,
};

function makeFragment(): BRDFragment {
  return BRDFragmentSchema.parse({
    schema_version: 1,
    amble_version: "0.5.0",
    brd_name: "test-brd",
    document: VALID_DOC,
    freeform_sections: {},
  });
}

let tmpDir: string;

beforeEach(() => {
  tmpDir = mkdtempSync(join(tmpdir(), "amble-frag-test-"));
});

afterEach(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("writeFragment / readFragment", () => {
  it("round-trips: written fragment can be read back identically", () => {
    const fragment = makeFragment();
    const brdDir = join(tmpDir, "brd", "test-brd");
    writeFragment(brdDir, fragment);
    const read = readFragment(brdDir);
    expect(read.schema_version).toBe(1);
    expect(read.brd_name).toBe("test-brd");
    expect(read.document.document_id).toBe("BRD-TEST-001");
  });

  it("creates .amble directory if it does not exist", () => {
    const fragment = makeFragment();
    const brdDir = join(tmpDir, "nested", "deeply", "brd");
    writeFragment(brdDir, fragment);
    const read = readFragment(brdDir);
    expect(read.brd_name).toBe("test-brd");
  });

  it("validates fragment schema on write (rejects invalid)", () => {
    const brdDir = join(tmpDir, "brd", "test-brd");
    expect(() => {
      // @ts-expect-error deliberately invalid
      writeFragment(brdDir, { schema_version: 99, brd_name: "" });
    }).toThrow();
  });
});

describe("registerBRDInIndex", () => {
  it("creates index.json when none exists", () => {
    const fragment = makeFragment();
    const brdDir = join(tmpDir, "brd", "test-brd");
    writeFragment(brdDir, fragment);
    registerBRDInIndex(tmpDir, "test-brd", true);

    const idx = JSON.parse(
      readFileSync(join(tmpDir, "brd", ".amble", "index.json"), "utf-8"),
    );
    expect(idx.schema_version).toBe(1);
    expect(idx.brds).toHaveLength(1);
    expect(idx.brds[0].name).toBe("test-brd");
    expect(idx.brds[0].is_primary).toBe(true);
  });

  it("first BRD automatically becomes primary", () => {
    const fragment = makeFragment();
    const brdDir = join(tmpDir, "brd", "test-brd");
    writeFragment(brdDir, fragment);
    registerBRDInIndex(tmpDir, "test-brd", true);

    const idx = JSON.parse(
      readFileSync(join(tmpDir, "brd", ".amble", "index.json"), "utf-8"),
    );
    expect(idx.brds[0].is_primary).toBe(true);
  });

  it("appends a second BRD without duplicating", () => {
    const fragment = makeFragment();
    const brdDir1 = join(tmpDir, "brd", "test-brd");
    writeFragment(brdDir1, fragment);
    registerBRDInIndex(tmpDir, "test-brd", true);

    const fragment2 = BRDFragmentSchema.parse({
      schema_version: 1,
      amble_version: "0.5.0",
      brd_name: "second-brd",
      document: {
        ...VALID_DOC,
        document_id: "BRD-SECOND-001",
        title: "Second BRD",
      },
      freeform_sections: {},
    });
    const brdDir2 = join(tmpDir, "brd", "second-brd");
    writeFragment(brdDir2, fragment2);
    registerBRDInIndex(tmpDir, "second-brd", false);

    const idx = JSON.parse(
      readFileSync(join(tmpDir, "brd", ".amble", "index.json"), "utf-8"),
    );
    expect(idx.brds).toHaveLength(2);
    expect(idx.brds.map((b: { name: string }) => b.name)).toContain("test-brd");
    expect(idx.brds.map((b: { name: string }) => b.name)).toContain(
      "second-brd",
    );
  });

  it("re-registering same BRD replaces without duplicating", () => {
    const fragment = makeFragment();
    const brdDir = join(tmpDir, "brd", "test-brd");
    writeFragment(brdDir, fragment);
    registerBRDInIndex(tmpDir, "test-brd", true);
    registerBRDInIndex(tmpDir, "test-brd", true);

    const idx = JSON.parse(
      readFileSync(join(tmpDir, "brd", ".amble", "index.json"), "utf-8"),
    );
    expect(idx.brds).toHaveLength(1);
  });
});
