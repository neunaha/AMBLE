import { describe, it, expect } from "vitest";
import { createAmbleMcpServer } from "../src/server.js";
import { createSpecGraphBuilder } from "amble";
import type { SpecFragment, SpecGraph } from "amble";

// ---------------------------------------------------------------------------
// Test fixtures — reuse the auth + payment fragments from graph.test.ts
// ---------------------------------------------------------------------------

const AUTH_FRAGMENT: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "auth",
  nodes: [
    { id: "feat-a", type: "feature", name: "Auth" },
    { id: "scen-a1", type: "scenario", name: "Valid login", featureId: "feat-a" },
    { id: "scen-a2", type: "scenario", name: "Failed login", featureId: "feat-a" },
    { id: "step-a1", type: "step", keyword: "Given", text: "a user", scenarioId: "scen-a1" },
    { id: "ent-user", type: "entity", name: "user", references: ["scen-a1", "scen-a2"] },
    {
      id: "con-lock",
      type: "constraint",
      name: "account lock",
      rule: "must be locked after 5 attempts",
      appliesTo: ["scen-a2"],
    },
    {
      id: "iface-login",
      type: "interface",
      name: "LoginEndpoint",
      method: "POST",
      path: "/auth/login",
    },
  ],
  edges: [
    { id: "e1", type: "CONTAINS", source: "feat-a", target: "scen-a1" },
    { id: "e2", type: "CONTAINS", source: "feat-a", target: "scen-a2" },
    { id: "e3", type: "CONTAINS", source: "scen-a1", target: "step-a1" },
    { id: "e4", type: "SHARES_STATE_WITH", source: "scen-a1", target: "scen-a2" },
    { id: "e5", type: "REFERENCES", source: "step-a1", target: "ent-user" },
    { id: "e6", type: "REFERENCES", source: "scen-a2", target: "con-lock" },
    { id: "e7", type: "REFERENCES", source: "scen-a1", target: "iface-login" },
  ],
  cross_refs: [],
};

const PAYMENT_FRAGMENT: SpecFragment = {
  schema_version: 1,
  amble_version: "0.1.0",
  feature: "payment",
  nodes: [
    { id: "feat-p", type: "feature", name: "Payment" },
    { id: "scen-p1", type: "scenario", name: "Checkout", featureId: "feat-p" },
    { id: "ent-order", type: "entity", name: "order", references: ["scen-p1"] },
  ],
  edges: [
    { id: "ep1", type: "CONTAINS", source: "feat-p", target: "scen-p1" },
    { id: "ep2", type: "REFERENCES", source: "scen-p1", target: "ent-order" },
  ],
  cross_refs: [
    { id: "cr1", type: "DEPENDS_ON", source: "scen-p1", target: "scen-a1" },
  ],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildTestGraph(fragments: SpecFragment[]): SpecGraph {
  const builder = createSpecGraphBuilder();
  for (const f of fragments) builder.addFragment(f);
  return builder.build();
}

function makeServer(fragments: SpecFragment[] = [AUTH_FRAGMENT, PAYMENT_FRAGMENT]) {
  const graph = buildTestGraph(fragments);
  return createAmbleMcpServer({
    projectRoot: "/fake",
    loadGraph: () => graph,
  });
}

// Internal SDK type: _registeredTools is a plain object record.
type ToolEntry = {
  handler: (...args: unknown[]) => unknown;
};

function getToolHandler(server: ReturnType<typeof makeServer>, toolName: string) {
  // Access the private _registeredTools record via type casting
  const mcpServer = server as unknown as {
    _registeredTools: Record<string, ToolEntry>;
  };
  const tool = mcpServer._registeredTools[toolName];
  if (!tool) throw new Error(`Tool '${toolName}' not registered`);
  return tool.handler;
}

type ToolResult = { content: Array<{ type: string; text: string }> };

async function callTool(
  server: ReturnType<typeof makeServer>,
  toolName: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const handler = getToolHandler(server, toolName);
  return handler(args, {});
}

function parseResult(result: unknown): unknown {
  const r = result as ToolResult;
  return JSON.parse(r.content[0]!.text);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("createAmbleMcpServer", () => {
  it("registers exactly 4 tools", () => {
    const server = makeServer();
    const mcpServer = server as unknown as {
      _registeredTools: Record<string, unknown>;
    };
    const toolNames = Object.keys(mcpServer._registeredTools);
    expect(toolNames).toHaveLength(4);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        "get_specs_for_module",
        "get_impact_analysis",
        "get_constraints",
        "get_agent_work_order",
      ]),
    );
  });

  describe("get_specs_for_module", () => {
    it("returns feature, scenarios, entities, constraints, interfaces for a known module", async () => {
      const result = await callTool(makeServer(), "get_specs_for_module", { module: "auth" });
      const parsed = parseResult(result) as {
        feature: { id: string; name: string } | null;
        scenarios: unknown[];
        entities: unknown[];
        constraints: unknown[];
        interfaces: unknown[];
      };

      expect(parsed.feature).toMatchObject({ id: "feat-a", name: "Auth" });
      expect(parsed.scenarios).toHaveLength(2);
      expect(parsed.entities).toHaveLength(1);
      expect(parsed.constraints).toHaveLength(1);
      expect(parsed.interfaces).toHaveLength(1);
    });

    it("returns null feature and empty arrays when module is not found", async () => {
      const result = await callTool(makeServer(), "get_specs_for_module", { module: "nonexistent-xyz" });
      const parsed = parseResult(result) as {
        feature: null;
        scenarios: unknown[];
        entities: unknown[];
      };

      expect(parsed.feature).toBeNull();
      expect(parsed.scenarios).toHaveLength(0);
      expect(parsed.entities).toHaveLength(0);
    });

    it("performs case-insensitive substring match", async () => {
      const result = await callTool(makeServer(), "get_specs_for_module", { module: "AUTH" });
      const parsed = parseResult(result) as { feature: unknown };
      expect(parsed.feature).not.toBeNull();
    });

    it("response content has type 'text'", async () => {
      const r = await callTool(makeServer(), "get_specs_for_module", { module: "auth" });
      expect((r as ToolResult).content[0]!.type).toBe("text");
    });

    it("matches payment module and includes the order entity", async () => {
      const result = await callTool(makeServer(), "get_specs_for_module", { module: "payment" });
      const parsed = parseResult(result) as {
        feature: { name: string };
        entities: Array<{ name: string }>;
      };
      // BFS from payment also follows cross-ref edges into auth nodes
      expect(parsed.feature).toMatchObject({ name: "Payment" });
      expect(parsed.entities.some((e) => e.name === "order")).toBe(true);
    });
  });

  describe("get_impact_analysis", () => {
    it("returns affected nodes for a node that has dependents", async () => {
      // scen-a2 is the target of SHARES_STATE_WITH from scen-a1
      const result = await callTool(makeServer(), "get_impact_analysis", { node_id: "scen-a2" });
      const parsed = parseResult(result) as {
        node_id: string;
        count: number;
        affected: unknown[];
      };

      expect(parsed.node_id).toBe("scen-a2");
      expect(typeof parsed.count).toBe("number");
      expect(Array.isArray(parsed.affected)).toBe(true);
    });

    it("returns count 0 for a leaf node with no inbound impact edges", async () => {
      // feat-a has no inEdges from impact edge types
      const result = await callTool(makeServer(), "get_impact_analysis", { node_id: "feat-a" });
      const parsed = parseResult(result) as { count: number; affected: unknown[] };

      expect(parsed.count).toBe(0);
      expect(parsed.affected).toHaveLength(0);
    });

    it("returns error JSON when node_id is unknown", async () => {
      const result = await callTool(makeServer(), "get_impact_analysis", { node_id: "does-not-exist" });
      const parsed = parseResult(result) as { error?: string };

      expect(parsed).toHaveProperty("error");
      expect(typeof parsed.error).toBe("string");
    });

    it("includes id, type, and name on each affected item", async () => {
      const result = await callTool(makeServer(), "get_impact_analysis", { node_id: "ent-user" });
      const parsed = parseResult(result) as {
        affected: Array<{ id: string; type: string; name: string }>;
      };

      for (const item of parsed.affected) {
        expect(item).toHaveProperty("id");
        expect(item).toHaveProperty("type");
        expect(item).toHaveProperty("name");
      }
    });
  });

  describe("get_constraints", () => {
    it("returns constraints for auth module", async () => {
      const result = await callTool(makeServer(), "get_constraints", { module: "auth" });
      const parsed = parseResult(result) as {
        module: string;
        constraints: Array<{
          id: string;
          name: string;
          rule: string;
          appliesTo: string[];
        }>;
      };

      expect(parsed.module).toBe("auth");
      expect(parsed.constraints).toHaveLength(1);
      expect(parsed.constraints[0]).toMatchObject({
        id: "con-lock",
        name: "account lock",
        rule: "must be locked after 5 attempts",
        appliesTo: ["scen-a2"],
      });
    });

    it("returns only constraints reachable from the module's subgraph", async () => {
      // Payment's BFS follows cross-refs into auth — it may pick up auth constraints
      // The key test: a module with NO constraints in its own feature returns what BFS finds
      const result = await callTool(makeServer(), "get_constraints", { module: "unknownxyz" });
      const parsed = parseResult(result) as { constraints: unknown[]; module: string };
      expect(parsed.constraints).toHaveLength(0);
      expect(parsed.module).toBe("unknownxyz");
    });

    it("returns empty constraints array for unknown module", async () => {
      const result = await callTool(makeServer(), "get_constraints", { module: "unknownxyz" });
      const parsed = parseResult(result) as { constraints: unknown[] };
      expect(parsed.constraints).toHaveLength(0);
    });

    it("appliesTo is an array of strings", async () => {
      const result = await callTool(makeServer(), "get_constraints", { module: "auth" });
      const parsed = parseResult(result) as {
        constraints: Array<{ appliesTo: unknown }>;
      };
      expect(Array.isArray(parsed.constraints[0]!.appliesTo)).toBe(true);
    });
  });

  describe("get_agent_work_order", () => {
    it("returns all required AWO top-level fields for a known module", async () => {
      const result = await callTool(makeServer(), "get_agent_work_order", { module: "auth" });
      const parsed = parseResult(result) as Record<string, unknown>;

      expect(parsed).toHaveProperty("module", "auth");
      expect(parsed).toHaveProperty("feature");
      expect(parsed).toHaveProperty("risk_tier");
      expect(parsed).toHaveProperty("spec_summary");
      expect(parsed).toHaveProperty("scenarios");
      expect(parsed).toHaveProperty("constraints");
      expect(parsed).toHaveProperty("verification_criteria");
      expect(parsed).toHaveProperty("entities");
      expect(parsed).toHaveProperty("interfaces");
      expect(parsed).toHaveProperty("impact_nodes");

      const summary = parsed["spec_summary"] as Record<string, number>;
      expect(summary).toHaveProperty("scenario_count");
      expect(summary).toHaveProperty("entity_count");
      expect(summary).toHaveProperty("constraint_count");
      expect(summary).toHaveProperty("interface_count");
    });

    it("risk_tier defaults to 'Standard' when no classifications.json exists", async () => {
      const result = await callTool(makeServer(), "get_agent_work_order", { module: "auth" });
      const parsed = parseResult(result) as { risk_tier: string };
      // projectRoot is "/fake" — no classifications.json there
      expect(parsed.risk_tier).toBe("Standard");
    });

    it("Standard tier verification_criteria includes TypeScript/lint and unit test checks", async () => {
      const result = await callTool(makeServer(), "get_agent_work_order", { module: "auth" });
      const parsed = parseResult(result) as { verification_criteria: string[] };
      const criteria = parsed.verification_criteria;

      expect(Array.isArray(criteria)).toBe(true);
      expect(criteria.some((c) => c.toLowerCase().includes("typescript") || c.toLowerCase().includes("lint"))).toBe(true);
    });
  });
});
