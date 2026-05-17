import { describe, it, expect } from "vitest";
import { parseIntentMVI, mapIntentToFreeform } from "../src/core/brd/seed-from-intent.js";

const FULL_MVI = [
  "# Minimum Viable Intent",
  "",
  "**Project:** smoke-test",
  "**Problem:** Users cannot do X because of Y",
  "**Users:** Devs, PMs",
  "**Capabilities:** cap-1, cap-2",
].join("\n");

describe("parseIntentMVI", () => {
  it("parses all 4 fields correctly", () => {
    const result = parseIntentMVI(FULL_MVI);
    expect(result).toEqual({
      project: "smoke-test",
      problem: "Users cannot do X because of Y",
      users: "Devs, PMs",
      capabilities: "cap-1, cap-2",
    });
  });

  it("returns null for missing fields", () => {
    const input = "# Minimum Viable Intent\n\n**Project:** test-proj\n";
    const result = parseIntentMVI(input);
    expect(result.project).toBe("test-proj");
    expect(result.problem).toBeNull();
    expect(result.users).toBeNull();
    expect(result.capabilities).toBeNull();
  });

  it("trims whitespace from values", () => {
    const input = "**Project:**   padded value   \n";
    const result = parseIntentMVI(input);
    expect(result.project).toBe("padded value");
  });

  it("ignores extra/unknown lines", () => {
    const input = [
      "# Minimum Viable Intent",
      "",
      "**Project:** my-proj",
      "**Author:** Alice",
      "**Created:** 2026-05-17",
      "**Problem:** The issue",
      "Some random line",
      "**Users:** Dev",
      "**Capabilities:** cap-a",
    ].join("\n");
    const result = parseIntentMVI(input);
    expect(result.project).toBe("my-proj");
    expect(result.problem).toBe("The issue");
    expect(result.users).toBe("Dev");
    expect(result.capabilities).toBe("cap-a");
  });

  it("is case-insensitive on field labels", () => {
    const input = "**project:** MyProj\n**PROBLEM:** The issue\n";
    const result = parseIntentMVI(input);
    expect(result.project).toBe("MyProj");
    expect(result.problem).toBe("The issue");
  });

  it("handles content with no heading", () => {
    const input = "**Project:** headless-proj\n**Problem:** A problem\n";
    const result = parseIntentMVI(input);
    expect(result.project).toBe("headless-proj");
    expect(result.problem).toBe("A problem");
  });

  it("returns all null for empty string", () => {
    const result = parseIntentMVI("");
    expect(result).toEqual({ project: null, problem: null, users: null, capabilities: null });
  });
});

describe("mapIntentToFreeform", () => {
  it("seeds executive_summary_what when project is set", () => {
    const parsed = { project: "my-app", problem: null, users: null, capabilities: null };
    const { freeform, title } = mapIntentToFreeform(parsed);
    expect(title).toBe("my-app");
    expect(freeform.executive_summary_what).toContain("my-app");
  });

  it("splits capabilities on commas into scope_in array", () => {
    const parsed = { project: null, problem: null, users: null, capabilities: "cap-a, cap-b, cap-c" };
    const { freeform } = mapIntentToFreeform(parsed);
    expect(freeform.scope_in).toEqual(["cap-a", "cap-b", "cap-c"]);
  });

  it("returns null title when project is null", () => {
    const parsed = { project: null, problem: "X", users: null, capabilities: null };
    const { title } = mapIntentToFreeform(parsed);
    expect(title).toBeNull();
  });

  it("seeds primary_users from users field", () => {
    const parsed = { project: null, problem: null, users: "Developer, PM", capabilities: null };
    const { freeform } = mapIntentToFreeform(parsed);
    expect(freeform.primary_users).toHaveLength(2);
    expect(freeform.primary_users![0]!.persona).toBe("Developer");
    expect(freeform.primary_users![1]!.persona).toBe("PM");
  });

  it("seeds problem_statement from problem field", () => {
    const parsed = { project: null, problem: "Users cannot log in", users: null, capabilities: null };
    const { freeform } = mapIntentToFreeform(parsed);
    expect(freeform.problem_statement).toBe("Users cannot log in");
  });

  it("returns empty freeform when all fields are null", () => {
    const parsed = { project: null, problem: null, users: null, capabilities: null };
    const { freeform, title } = mapIntentToFreeform(parsed);
    expect(title).toBeNull();
    expect(freeform.scope_in).toBeUndefined();
    expect(freeform.primary_users).toBeUndefined();
    expect(freeform.problem_statement).toBeUndefined();
  });

  it("trims capability entries after comma split", () => {
    const parsed = { project: null, problem: null, users: null, capabilities: "  alpha  ,  beta  , gamma" };
    const { freeform } = mapIntentToFreeform(parsed);
    expect(freeform.scope_in).toEqual(["alpha", "beta", "gamma"]);
  });
});
