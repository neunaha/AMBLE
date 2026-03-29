import { describe, it, expect } from "vitest";
import type {
  GenerationContext,
  LLMGateway,
  LLMMessage,
  LLMResponse,
  LLMProvider,
  ValidationPipeline,
  Validator,
  ValidationResult,
  ValidationSeverity,
  Plugin,
  PluginRegistry,
  PluginType,
  FeatureNode,
  ScenarioNode,
  StepNode,
  EntityNode,
  SpecFragment,
  NodeType,
  EdgeType,
  GraphEdge,
} from "../src/core/interfaces/index.js";

describe("extension interfaces", () => {
  it("GenerationContext has required shape", () => {
    const ctx: GenerationContext = {
      userIntent: "Users can log in with email and password",
    };
    expect(ctx.userIntent).toBe("Users can log in with email and password");
    expect(ctx.existingGraph).toBeUndefined();
    expect(ctx.learnedPatterns).toBeUndefined();
    expect(ctx.domainTemplates).toBeUndefined();
  });

  it("LLMMessage and LLMResponse have correct structure", () => {
    const msg: LLMMessage = { role: "user", content: "hello" };
    expect(msg.role).toBe("user");

    const resp: LLMResponse = {
      content: "response text",
      model: "claude-sonnet-4-20250514",
      usage: { inputTokens: 10, outputTokens: 20 },
    };
    expect(resp.content).toBe("response text");
    expect(resp.usage.inputTokens).toBe(10);
  });

  it("ValidationResult has severity levels", () => {
    const result: ValidationResult = {
      valid: false,
      severity: "error",
      message: "Step violates 1SNF",
      source: "snf-checker",
    };
    expect(result.valid).toBe(false);
    expect(result.severity).toBe("error");
  });

  it("FeatureNode has required fields", () => {
    const node: FeatureNode = {
      id: "feat-001",
      type: "feature",
      name: "User Authentication",
      description: "Login and registration flows",
    };
    expect(node.type).toBe("feature");
    expect(node.name).toBe("User Authentication");
  });

  it("ScenarioNode links to feature", () => {
    const node: ScenarioNode = {
      id: "scen-001",
      type: "scenario",
      name: "Valid login with correct credentials",
      featureId: "feat-001",
      tags: ["@auth", "@critical"],
    };
    expect(node.featureId).toBe("feat-001");
    expect(node.tags).toContain("@critical");
  });

  it("StepNode has keyword and text", () => {
    const node: StepNode = {
      id: "step-001",
      type: "step",
      keyword: "Given",
      text: "a registered user with email '<email>'",
      scenarioId: "scen-001",
    };
    expect(node.keyword).toBe("Given");
  });

  it("EntityNode extracted from steps", () => {
    const node: EntityNode = {
      id: "ent-001",
      type: "entity",
      name: "User",
      references: ["scen-001", "scen-002"],
    };
    expect(node.name).toBe("User");
    expect(node.references).toHaveLength(2);
  });

  it("SpecFragment has schema version", () => {
    const fragment: SpecFragment = {
      schema_version: 1,
      amble_version: "0.1.0",
      feature: "auth/login",
      nodes: [],
      edges: [],
    };
    expect(fragment.schema_version).toBe(1);
    expect(fragment.amble_version).toBe("0.1.0");
  });

  it("GraphEdge connects nodes with typed relationships", () => {
    const edge: GraphEdge = {
      id: "edge-001",
      type: "DEPENDS_ON",
      source: "scen-001",
      target: "scen-002",
    };
    expect(edge.type).toBe("DEPENDS_ON");
  });
});
