import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeSpecFiles, readFeatureList, readFeature } from "../src/storage/file-writer.js";
import { createFragment } from "../src/storage/fragment.js";
import type { FeatureNode, ScenarioNode, StepNode, SpecFragment } from "../src/core/interfaces/index.js";

describe("file writer", () => {
  let testDir: string;
  let specsDir: string;

  beforeEach(() => {
    testDir = mkdtempSync(join(tmpdir(), "amble-test-"));
    specsDir = join(testDir, "specs");
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  // --- Writing ---

  it("writes .feature, contract.yaml, and fragment.json", () => {
    writeSpecFiles(specsDir, "auth-login", {
      gherkinSource: "Feature: Login\n  Scenario: Valid login\n    Given a user\n    When they log in\n    Then they see dashboard",
      contractYaml: "scenarios:\n  - valid-login\n",
      fragment: createFragment("auth-login", [], []),
    });

    expect(existsSync(join(specsDir, "auth-login", "login.feature"))).toBe(true);
    expect(existsSync(join(specsDir, "auth-login", "contract.yaml"))).toBe(true);
    expect(existsSync(join(specsDir, "auth-login", ".amble", "fragment.json"))).toBe(true);
  });

  it("fragment.json has correct schema_version", () => {
    writeSpecFiles(specsDir, "auth-login", {
      gherkinSource: "Feature: Login\n  Scenario: X\n    Given y",
      contractYaml: "",
      fragment: createFragment("auth-login", [], []),
    });

    const fragment = JSON.parse(
      readFileSync(join(specsDir, "auth-login", ".amble", "fragment.json"), "utf-8"),
    ) as SpecFragment;
    expect(fragment.schema_version).toBe(1);
    expect(fragment.amble_version).toBe("0.5.0");
    expect(fragment.feature).toBe("auth-login");
  });

  it("feature content is written correctly", () => {
    const gherkin = "Feature: Test\n  Scenario: S1\n    Given step";
    writeSpecFiles(specsDir, "test-feat", {
      gherkinSource: gherkin,
      contractYaml: "key: value",
      fragment: createFragment("test-feat", [], []),
    });

    const featureContent = readFileSync(join(specsDir, "test-feat", "feat.feature"), "utf-8");
    expect(featureContent).toBe(gherkin);

    const contractContent = readFileSync(join(specsDir, "test-feat", "contract.yaml"), "utf-8");
    expect(contractContent).toBe("key: value");
  });

  it("can overwrite existing feature files", () => {
    writeSpecFiles(specsDir, "auth-login", {
      gherkinSource: "Feature: V1\n  Scenario: X\n    Given y",
      contractYaml: "v1",
      fragment: createFragment("auth-login", [], []),
    });

    writeSpecFiles(specsDir, "auth-login", {
      gherkinSource: "Feature: V2\n  Scenario: X\n    Given y",
      contractYaml: "v2",
      fragment: createFragment("auth-login", [], []),
    });

    const content = readFileSync(join(specsDir, "auth-login", "login.feature"), "utf-8");
    expect(content).toContain("V2");
  });

  it("handles feature names with multiple hyphens", () => {
    writeSpecFiles(specsDir, "payment-stripe-checkout", {
      gherkinSource: "Feature: Checkout\n  Scenario: X\n    Given y",
      contractYaml: "",
      fragment: createFragment("payment-stripe-checkout", [], []),
    });

    // Should use last segment as base name
    expect(existsSync(join(specsDir, "payment-stripe-checkout", "checkout.feature"))).toBe(true);
  });

  it("handles feature names with single word", () => {
    writeSpecFiles(specsDir, "auth", {
      gherkinSource: "Feature: Auth\n  Scenario: X\n    Given y",
      contractYaml: "",
      fragment: createFragment("auth", [], []),
    });

    expect(existsSync(join(specsDir, "auth", "auth.feature"))).toBe(true);
  });

  it("writes fragment with nodes and edges", () => {
    const nodes: FeatureNode[] = [{ id: "f1", type: "feature", name: "Login" }];
    const fragment = createFragment("auth", nodes, []);

    writeSpecFiles(specsDir, "auth", {
      gherkinSource: "Feature: Auth\n  Scenario: X\n    Given y",
      contractYaml: "",
      fragment,
    });

    const written = JSON.parse(
      readFileSync(join(specsDir, "auth", ".amble", "fragment.json"), "utf-8"),
    ) as SpecFragment;
    expect(written.nodes).toHaveLength(1);
    expect(written.nodes[0]?.type).toBe("feature");
  });

  // --- Reading feature list ---

  describe("readFeatureList", () => {
    it("returns feature names from specs directory", () => {
      writeSpecFiles(specsDir, "auth-login", {
        gherkinSource: "Feature: A\n  Scenario: X\n    Given y",
        contractYaml: "",
        fragment: createFragment("auth-login", [], []),
      });
      writeSpecFiles(specsDir, "payment-checkout", {
        gherkinSource: "Feature: B\n  Scenario: X\n    Given y",
        contractYaml: "",
        fragment: createFragment("payment-checkout", [], []),
      });

      const features = readFeatureList(specsDir);
      expect(features).toContain("auth-login");
      expect(features).toContain("payment-checkout");
      expect(features).toHaveLength(2);
    });

    it("returns empty array for nonexistent directory", () => {
      const features = readFeatureList(join(testDir, "nonexistent"));
      expect(features).toHaveLength(0);
    });

    it("excludes hidden directories (.amble)", () => {
      writeSpecFiles(specsDir, "auth", {
        gherkinSource: "Feature: A\n  Scenario: X\n    Given y",
        contractYaml: "",
        fragment: createFragment("auth", [], []),
      });

      const features = readFeatureList(specsDir);
      expect(features).not.toContain(".amble");
      // .amble might exist at specs/.amble level from other operations
      const featureNames = features.filter((f) => !f.startsWith("."));
      expect(featureNames).toContain("auth");
    });

    it("returns empty array for empty specs directory", () => {
      const { mkdirSync } = require("node:fs") as typeof import("node:fs");
      mkdirSync(specsDir, { recursive: true });
      const features = readFeatureList(specsDir);
      expect(features).toHaveLength(0);
    });
  });

  // --- Reading individual features ---

  describe("readFeature", () => {
    it("returns .feature content", () => {
      const gherkin = "Feature: Login\n  Scenario: Valid\n    Given a user";
      writeSpecFiles(specsDir, "auth-login", {
        gherkinSource: gherkin,
        contractYaml: "",
        fragment: createFragment("auth-login", [], []),
      });

      const content = readFeature(specsDir, "auth-login");
      expect(content).toContain("Feature: Login");
    });

    it("throws for nonexistent feature", () => {
      expect(() => readFeature(specsDir, "nonexistent")).toThrow("not found");
    });

    it("throws when feature directory has no .feature file", () => {
      const { mkdirSync } = require("node:fs") as typeof import("node:fs");
      mkdirSync(join(specsDir, "empty-feat"), { recursive: true });
      expect(() => readFeature(specsDir, "empty-feat")).toThrow("No .feature file");
    });
  });
});

describe("fragment creator", () => {
  it("creates fragment with schema version 1", () => {
    const fragment = createFragment("test", [], []);
    expect(fragment.schema_version).toBe(1);
    expect(fragment.amble_version).toBe("0.5.0");
  });

  it("includes provided nodes", () => {
    const nodes: FeatureNode[] = [
      { id: "f1", type: "feature", name: "Login" },
    ];
    const fragment = createFragment("auth", nodes, []);
    expect(fragment.nodes).toHaveLength(1);
    expect(fragment.nodes[0]).toEqual(nodes[0]);
  });

  it("includes provided edges", () => {
    const edges = [
      { id: "e1", type: "DEPENDS_ON" as const, source: "s1", target: "s2" },
    ];
    const fragment = createFragment("auth", [], edges);
    expect(fragment.edges).toHaveLength(1);
  });

  it("sets feature name", () => {
    const fragment = createFragment("payment-checkout", [], []);
    expect(fragment.feature).toBe("payment-checkout");
  });

  it("handles empty strings for feature name", () => {
    const fragment = createFragment("", [], []);
    expect(fragment.feature).toBe("");
    expect(fragment.schema_version).toBe(1);
  });
});
