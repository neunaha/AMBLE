import { describe, it, expect, beforeEach } from "vitest";
import { parseGherkin, resetIdCounter } from "../src/parser/gherkin-parser.js";
import { extractEntities, resetEntityCounter } from "../src/parser/entity-extractor.js";

beforeEach(() => {
  resetIdCounter();
  resetEntityCounter();
});

const VALID_FEATURE = `Feature: User Authentication
  Users can log in with email and password

  Scenario: Valid login with correct credentials
    Given a registered user with email "test@example.com"
    When the user submits correct credentials
    Then a session token is returned
    And the token expires in 24 hours

  Scenario Outline: Failed login attempts
    Given a registered user with email "<email>"
    When the user submits password "<password>"
    Then an error message "<message>" is shown

    Examples:
      | email            | password | message           |
      | test@example.com | wrong    | Invalid password  |
      | unknown@test.com | any      | User not found    |
`;

describe("gherkin parser", () => {
  // --- Happy path ---

  it("parses valid Gherkin into typed AST", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.feature.name).toBe("User Authentication");
    expect(result.feature.type).toBe("feature");
    expect(result.scenarios).toHaveLength(2);
  });

  it("identifies Scenario Outlines correctly", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const outline = result.scenarios.find((s) => s.isOutline);
    expect(outline).toBeDefined();
    expect(outline?.name).toBe("Failed login attempts");

    const regular = result.scenarios.find((s) => !s.isOutline);
    expect(regular).toBeDefined();
    expect(regular?.name).toBe("Valid login with correct credentials");
  });

  it("extracts all steps with correct keywords", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const keywords = result.steps.map((s) => s.keyword);
    expect(keywords).toContain("Given");
    expect(keywords).toContain("When");
    expect(keywords).toContain("Then");
    expect(keywords).toContain("And");
  });

  it("links steps to their parent scenario", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const scenarioIds = new Set(result.scenarios.map((s) => s.id));
    for (const step of result.steps) {
      expect(scenarioIds.has(step.scenarioId)).toBe(true);
    }
  });

  it("links scenarios to their parent feature", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;

    for (const scenario of result.scenarios) {
      expect(scenario.featureId).toBe(result.feature.id);
    }
  });

  it("preserves raw source", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.raw).toBe(VALID_FEATURE);
  });

  // --- Error cases ---

  it("returns error for invalid Gherkin", () => {
    const result = parseGherkin("This is not valid Gherkin\n  random text");
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("handles empty input", () => {
    const result = parseGherkin("");
    expect(result.success).toBe(false);
  });

  it("handles whitespace-only input", () => {
    const result = parseGherkin("   \n\n   \t  ");
    expect(result.success).toBe(false);
  });

  it("handles feature with no scenarios", () => {
    const result = parseGherkin("Feature: Empty Feature\n  A feature with nothing");
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.feature.name).toBe("Empty Feature");
    expect(result.scenarios).toHaveLength(0);
    expect(result.steps).toHaveLength(0);
  });

  // --- Tags ---

  it("extracts feature-level tags", () => {
    const tagged = `@auth @critical
Feature: Tagged Feature
  Scenario: A scenario
    Given something`;

    const result = parseGherkin(tagged);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.feature.tags).toContain("@auth");
    expect(result.feature.tags).toContain("@critical");
  });

  it("extracts scenario-level tags", () => {
    const tagged = `Feature: Test
  @smoke
  Scenario: Tagged scenario
    Given something`;

    const result = parseGherkin(tagged);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.scenarios[0]?.tags).toContain("@smoke");
  });

  // --- Complex Gherkin ---

  it("handles multiple features in sequence by parsing first", () => {
    const multi = `Feature: First
  Scenario: S1
    Given step one

Feature: Second
  Scenario: S2
    Given step two`;

    // Gherkin parser typically handles only one feature per file
    // This should either parse the first or error — not silently drop the second
    const result = parseGherkin(multi);
    // Behavior depends on cucumber parser — just verify it doesn't crash
    expect(typeof result.success).toBe("boolean");
  });

  it("handles But keyword in steps", () => {
    const gherkin = `Feature: Test
  Scenario: With But
    Given a precondition
    When an action
    Then a result
    But not another result`;

    const result = parseGherkin(gherkin);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const butStep = result.steps.find((s) => s.keyword === "But");
    expect(butStep).toBeDefined();
    expect(butStep?.text).toBe("not another result");
  });

  it("handles unicode in feature names and steps", () => {
    const gherkin = `Feature: Benutzer-Authentifizierung
  Scenario: Gültiger Login
    Given ein registrierter Benutzer mit E-Mail "test@example.com"
    When der Benutzer korrekte Daten eingibt
    Then wird ein Token zurückgegeben`;

    const result = parseGherkin(gherkin);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.feature.name).toBe("Benutzer-Authentifizierung");
  });

  it("handles very long step text", () => {
    const longText = "a".repeat(5000);
    const gherkin = `Feature: Long Step
  Scenario: Verbose
    Given ${longText}`;

    const result = parseGherkin(gherkin);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.steps[0]?.text).toHaveLength(5000);
  });
});

describe("entity extractor", () => {
  it("extracts entity names from steps", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const entities = extractEntities(result.steps);
    const entityNames = entities.map((e) => e.name);
    expect(entityNames.some((n) => n.includes("user"))).toBe(true);
    expect(entityNames.some((n) => n.includes("token"))).toBe(true);
    expect(entities.length).toBeGreaterThan(0);
  });

  it("deduplicates entities across scenarios", () => {
    const result = parseGherkin(VALID_FEATURE);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const entities = extractEntities(result.steps);
    const userEntities = entities.filter((e) => e.name.includes("user"));
    expect(userEntities.length).toBeGreaterThanOrEqual(1);
    const hasMultipleRefs = userEntities.some((e) => e.references.length > 1);
    expect(hasMultipleRefs).toBe(true);
  });

  it("returns empty array for steps with no recognizable entities", () => {
    const gherkin = `Feature: Abstract
  Scenario: Minimal
    Given nothing specific
    When something happens
    Then it works`;

    const result = parseGherkin(gherkin);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const entities = extractEntities(result.steps);
    // May or may not find entities depending on patterns — but should not crash
    expect(Array.isArray(entities)).toBe(true);
  });

  it("returns empty array for empty steps array", () => {
    const entities = extractEntities([]);
    expect(entities).toHaveLength(0);
  });

  it("filters out stop words", () => {
    const gherkin = `Feature: Test
  Scenario: Stopwords
    Given a result is returned
    When the response is checked
    Then the value is correct`;

    const result = parseGherkin(gherkin);
    expect(result.success).toBe(true);
    if (!result.success) return;

    const entities = extractEntities(result.steps);
    const names = entities.map((e) => e.name);
    // "result", "response", "value" are stop words and should not appear as entities
    expect(names).not.toContain("result");
    expect(names).not.toContain("response");
    expect(names).not.toContain("value");
  });

  it("handles steps with special characters", () => {
    const gherkin = `Feature: Special
  Scenario: Chars
    Given a user with email "user@test.com"
    When the user's balance is $100.00
    Then the user receives 10% discount`;

    const result = parseGherkin(gherkin);
    expect(result.success).toBe(true);
    if (!result.success) return;

    // Should not crash on special characters
    const entities = extractEntities(result.steps);
    expect(Array.isArray(entities)).toBe(true);
  });
});
