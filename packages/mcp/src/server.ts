/**
 * AMBLE MCP Server — exposes the GS-BDD Spec Graph to AI coding agents.
 * Four tools: get_specs_for_module, get_impact_analysis, get_constraints, get_agent_work_order.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SpecGraph, ConstraintNode, InterfaceNode } from "amble";
import { createSpecGraphBuilder, readIndex, readFragment } from "amble";
import { join } from "node:path";
import { readFileSync } from "node:fs";

// ---------------------------------------------------------------------------
// Graph loader (injectable for tests)
// ---------------------------------------------------------------------------

export type GraphLoader = (projectRoot: string) => SpecGraph;

function loadGraphFromDisk(projectRoot: string): SpecGraph {
  const specsDir = join(projectRoot, "specs");
  const featureNames = readIndex(specsDir);
  const builder = createSpecGraphBuilder();
  for (const name of featureNames) {
    try {
      builder.addFragment(readFragment(specsDir, name));
    } catch {
      // skip fragments that cannot be read
    }
  }
  return builder.build();
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

export interface McpServerConfig {
  readonly projectRoot: string;
  readonly loadGraph?: GraphLoader;
}

export function createAmbleMcpServer(config: McpServerConfig): McpServer {
  const loader = config.loadGraph ?? loadGraphFromDisk;

  const server = new McpServer({
    name: "amble-mcp",
    version: "0.1.0",
  });

  // --- Tool 1: get_specs_for_module ---
  server.registerTool(
    "get_specs_for_module",
    {
      description:
        "Get all specs (scenarios, entities, constraints, interfaces) for a feature module. Pass a feature name or substring.",
      inputSchema: {
        module: z.string().describe("Feature name or substring to search for"),
      },
    },
    ({ module }) => {
      const graph = loader(config.projectRoot);
      const result = graph.queryByModule(module);

      const featureNode = result.nodes.find((n) => n.type === "feature");
      const nodeName = (n: { id: string }): string =>
        "name" in n ? (n as { id: string; name: string }).name : n.id;

      const output = {
        feature: featureNode
          ? { id: featureNode.id, name: nodeName(featureNode) }
          : null,
        scenarios: result.nodes
          .filter((n) => n.type === "scenario")
          .map((n) => ({ id: n.id, name: nodeName(n) })),
        entities: result.nodes
          .filter((n) => n.type === "entity")
          .map((n) => ({ id: n.id, name: nodeName(n) })),
        constraints: result.nodes
          .filter((n) => n.type === "constraint")
          .map((n) => ({ id: n.id, name: nodeName(n) })),
        interfaces: result.nodes
          .filter((n) => n.type === "interface")
          .map((n) => ({ id: n.id, name: nodeName(n) })),
      };

      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
      };
    },
  );

  // --- Tool 2: get_impact_analysis ---
  server.registerTool(
    "get_impact_analysis",
    {
      description:
        "Get transitive impact analysis for a node — which specs depend on it via REFERENCES, SHARES_STATE_WITH, REQUIRES, or PRECEDES edges.",
      inputSchema: {
        node_id: z.string().describe("Node ID to analyze"),
      },
    },
    ({ node_id }) => {
      const graph = loader(config.projectRoot);

      let impact;
      try {
        impact = graph.getImpact(node_id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: JSON.stringify({ error: msg }) }],
        };
      }

      const affected = impact.affected.map((n) => ({
        id: n.id,
        type: n.type,
        name: "name" in n ? (n as { id: string; name: string }).name : n.id,
      }));

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ node_id, affected, count: affected.length }, null, 2),
          },
        ],
      };
    },
  );

  // --- Tool 3: get_constraints ---
  server.registerTool(
    "get_constraints",
    {
      description:
        "Get all business rule constraints for a feature module.",
      inputSchema: {
        module: z.string().describe("Feature name or substring to search for"),
      },
    },
    ({ module }) => {
      const graph = loader(config.projectRoot);
      const result = graph.queryByModule(module);

      const constraints = result.nodes
        .filter((n): n is ConstraintNode => n.type === "constraint")
        .map((n) => ({
          id: n.id,
          name: n.name,
          rule: n.rule,
          appliesTo: [...n.appliesTo],
        }));

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ module, constraints }, null, 2),
          },
        ],
      };
    },
  );

  // --- Tool 4: get_agent_work_order ---
  server.registerTool(
    "get_agent_work_order",
    {
      description:
        "Get a complete Agent Work Order (AWO) for a module — compiled spec + constraints + verification criteria + traceability for AI agents.",
      inputSchema: {
        module: z.string().describe("Feature module name or substring"),
      },
    },
    ({ module }) => {
      const graph = loader(config.projectRoot);
      const output = buildAgentWorkOrder(graph, config.projectRoot, module);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
      };
    },
  );

  // --- Tool 5: get_work_order_for_wave ---
  server.registerTool(
    "get_work_order_for_wave",
    {
      description:
        "Get batched Agent Work Orders for multiple modules — for orchestrators dispatching parallel workers. Returns an array of AWOs in the same format as get_agent_work_order, plus a cross-module impact summary.",
      inputSchema: {
        modules: z
          .array(z.string())
          .min(1)
          .max(10)
          .describe("Array of feature module names or substrings to look up"),
      },
    },
    ({ modules }) => {
      const graph = loader(config.projectRoot);
      const workOrders = modules.map((mod) =>
        buildAgentWorkOrder(graph, config.projectRoot, mod),
      );
      // Cross-module impact: any impact node referenced by >1 module
      const allImpactIds = workOrders.flatMap((o) =>
        o.impact_nodes.map((n: { id: string }) => n.id),
      );
      const seen = new Set<string>();
      const shared = allImpactIds.filter((id: string) => {
        if (seen.has(id)) return true;
        seen.add(id);
        return false;
      });
      const output = {
        workOrders,
        sharedImpactNodes: [...new Set(shared)],
      };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
      };
    },
  );

  return server;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildAgentWorkOrder(
  graph: SpecGraph,
  projectRoot: string,
  module: string,
): Record<string, unknown> {
  const result = graph.queryByModule(module);
  const featureNode = result.nodes.find((n) => n.type === "feature");
  const nodeName = (n: { id: string }): string =>
    "name" in n ? (n as { id: string; name: string }).name : n.id;

  let risk_tier = "Standard";
  if (featureNode) {
    try {
      const classPath = join(projectRoot, "specs", ".amble", "classifications.json");
      const rawJson = readFileSync(classPath, "utf-8");
      const classIndex = JSON.parse(rawJson) as {
        classifications?: Record<string, { tier?: unknown }>;
      };
      const classData = classIndex.classifications ?? {};
      const featureName = nodeName(featureNode).toLowerCase();
      const entry = classData[module] ?? classData[featureName];
      if (entry?.tier && typeof entry.tier === "string") {
        risk_tier = entry.tier;
      }
    } catch {
      // default to Standard
    }
  }

  const scenarios = result.nodes
    .filter((n) => n.type === "scenario")
    .map((n) => ({ id: n.id, name: nodeName(n) }));

  const constraints = result.nodes
    .filter((n): n is ConstraintNode => n.type === "constraint")
    .map((n) => ({ id: n.id, name: n.name, rule: n.rule, appliesTo: [...n.appliesTo] }));

  const entities = result.nodes
    .filter((n) => n.type === "entity")
    .map((n) => ({ id: n.id, name: nodeName(n) }));

  const interfaces = result.nodes
    .filter((n): n is InterfaceNode => n.type === "interface")
    .map((n) => ({
      id: n.id,
      name: n.name,
      ...(n.method !== undefined ? { method: n.method } : {}),
      ...(n.path !== undefined ? { path: n.path } : {}),
    }));

  const verification_criteria = buildVerificationCriteria(risk_tier, constraints);

  let impact_nodes: Array<{ id: string; type: string; name: string }> = [];
  if (featureNode) {
    try {
      const impact = graph.getImpact(featureNode.id);
      impact_nodes = impact.affected.map((n) => ({
        id: n.id,
        type: n.type,
        name: "name" in n ? (n as { name: string }).name : n.id,
      }));
    } catch {
      // no impact data
    }
  }

  return {
    module,
    feature: featureNode ? { id: featureNode.id, name: nodeName(featureNode) } : null,
    risk_tier,
    spec_summary: {
      scenario_count: scenarios.length,
      entity_count: entities.length,
      constraint_count: constraints.length,
      interface_count: interfaces.length,
    },
    scenarios,
    constraints,
    verification_criteria,
    entities,
    interfaces,
    impact_nodes,
  };
}

function buildVerificationCriteria(
  tier: string,
  constraints: readonly { rule: string }[],
): string[] {
  const constraintChecklist = constraints.map((c) => `Verify constraint: ${c.rule}`);
  switch (tier) {
    case "Critical":
      return [
        "All constraints verified with BCSF",
        "Sequential adversarial review required (2 passes)",
        "Impact analysis for all dependents required",
        ...constraintChecklist,
      ];
    case "Important":
      return [
        "All scenarios covered by constraints",
        "Single adversarial review pass required",
        ...constraintChecklist,
      ];
    default:
      return [
        "TypeScript/lint checks pass",
        "Unit tests cover main scenarios",
        ...constraintChecklist,
      ];
  }
}
