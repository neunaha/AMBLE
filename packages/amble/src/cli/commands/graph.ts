/**
 * `amble graph` subcommands: rebuild, impact, query
 * Phase 2: GS-BDD graph engine CLI surface.
 */

import type { Command } from "commander";
import { join } from "node:path";
import { resolveProjectDir } from "../resolve-project.js";
import { readFeatureList, readFeature, writeFragment } from "../../storage/file-writer.js";
import { readFragment } from "../../storage/fragment-reader.js";
import { writeIndex } from "../../storage/index-writer.js";
import { writeCrossRefs } from "../../storage/cross-refs-writer.js";
import { createFragment } from "../../storage/fragment.js";
import { createSpecGraphBuilder } from "../../core/graph/spec-graph.js";
import { parseGherkin } from "../../parser/gherkin-parser.js";
import { extractEntities } from "../../parser/entity-extractor.js";
import { extractConstraints } from "../../parser/constraint-extractor.js";
import { extractInterfaces } from "../../parser/interface-extractor.js";
import { buildIntraFeatureEdges } from "../../parser/edge-builder.js";
import type { SpecFragment, GraphEdge } from "../../core/interfaces/index.js";
import { buildCrossFeatureEdges } from "../../parser/cross-feature-edge-builder.js";

export function registerGraphCommands(program: Command): void {
  const graph = program
    .command("graph")
    .description("Manage the GS-BDD specification graph");

  // --- amble graph rebuild ---
  graph
    .command("rebuild")
    .description("Rebuild the full spec graph from all .feature files and fragments")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .action(async (options: { dir: string; project?: string }) => {
      const specsDir = join(resolveProjectDir(options), "specs");
      const featureNames = readFeatureList(specsDir);

      if (featureNames.length === 0) {
        console.log("No features found. Run `amble spec generate` first.");
        return;
      }

      const allFragments = new Map<string, SpecFragment>();

      for (const featureName of featureNames) {
        let fragment: SpecFragment;

        try {
          fragment = readFragment(specsDir, featureName);
        } catch {
          // Fragment missing — parse the .feature file and create one
          try {
            const source = readFeature(specsDir, featureName);
            const parseResult = parseGherkin(source);

            if (!parseResult.success) {
              console.warn(`  ⚠ Could not parse ${featureName}: ${parseResult.errors.join(", ")}`);
              continue;
            }

            const entities = extractEntities(parseResult.steps);
            const constraints = extractConstraints(parseResult.steps);
            const interfaces = extractInterfaces(parseResult.steps);
            const edges = buildIntraFeatureEdges(
              parseResult.feature,
              parseResult.scenarios,
              parseResult.steps,
              entities,
              constraints,
            );

            const nodes = [
              parseResult.feature,
              ...parseResult.scenarios,
              ...parseResult.steps,
              ...entities,
              ...constraints,
              ...interfaces,
            ];

            fragment = createFragment(featureName, nodes, edges, [], source);
            // Persist recovered fragment so impact/query can reload it
            writeFragment(specsDir, featureName, fragment);
          } catch (parseErr) {
            const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
            console.warn(`  ⚠ Skipping ${featureName}: ${msg}`);
            continue;
          }
        }

        allFragments.set(featureName, fragment);
      }

      // Detect cross-feature edges from shared entities
      const crossRefEdges = buildCrossFeatureEdges([...allFragments.values()]);

      // Assign detected cross_refs back to the relevant fragments and persist
      const edgesByFeature = new Map<string, GraphEdge[]>();
      for (const edge of crossRefEdges) {
        // Find which feature owns the source node
        for (const [featureName, fragment] of allFragments) {
          if (fragment.nodes.some((n) => n.id === edge.source)) {
            const list = edgesByFeature.get(featureName) ?? [];
            list.push(edge);
            edgesByFeature.set(featureName, list);
            break;
          }
        }
      }

      const builder = createSpecGraphBuilder();
      for (const [featureName, fragment] of allFragments) {
        const detectedCrossRefs = edgesByFeature.get(featureName) ?? [];
        const updatedFragment: SpecFragment = {
          ...fragment,
          cross_refs: [...detectedCrossRefs],
        };
        allFragments.set(featureName, updatedFragment);
        writeFragment(specsDir, featureName, updatedFragment);
        builder.addFragment(updatedFragment);
      }

      const builtGraph = builder.build();

      // Write computed indexes
      writeIndex(specsDir, [...featureNames], {
        nodeCount: builtGraph.nodeCount,
        edgeCount: builtGraph.edgeCount,
      });
      writeCrossRefs(specsDir, [...crossRefEdges]);

      console.log(
        `Graph rebuilt: ${builtGraph.nodeCount} nodes, ${builtGraph.edgeCount} edges across ${builtGraph.featureCount} features`,
      );
    });

  // --- amble graph impact <node-id> ---
  graph
    .command("impact <node-id>")
    .description("Show transitive impact of changing a node")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .action(async (nodeId: string, options: { dir: string; project?: string }) => {
      const specsDir = join(resolveProjectDir(options), "specs");
      const featureNames = readFeatureList(specsDir);

      if (featureNames.length === 0) {
        console.log("No features found. Run `amble graph rebuild` first.");
        process.exit(1);
      }

      const builder = createSpecGraphBuilder();
      for (const featureName of featureNames) {
        try {
          const fragment = readFragment(specsDir, featureName);
          builder.addFragment(fragment);
        } catch {
          // Skip missing fragments
        }
      }

      const graph = builder.build();

      // Resolve node ID: try exact UUID match, then feature-node name, then any-node name
      let resolvedNodeId = nodeId;
      if (!graph.getNode(nodeId)) {
        const lowerQuery = nodeId.toLowerCase();
        // Prefer exact feature-node name match (most common UAT usage: "amble graph impact backend")
        const featureMatches = graph.getNodes().filter(
          (n) => n.type === "feature" && "name" in n &&
            (n as { name: string }).name.toLowerCase().includes(lowerQuery),
        );
        const candidates = featureMatches.length > 0
          ? featureMatches
          : graph.getNodes().filter(
              (n) => "name" in n && (n as { name: string }).name.toLowerCase().includes(lowerQuery),
            );
        if (candidates.length === 0) {
          console.error(`Node '${nodeId}' not found in graph.`);
          process.exit(1);
        }
        if (candidates.length > 1) {
          const names = candidates.map((n) => `${"name" in n ? (n as { name: string }).name : n.id} (${n.id})`).join("\n    ");
          console.error(`Ambiguous node name '${nodeId}'. Matches:\n    ${names}\nUse the full node ID instead.`);
          process.exit(1);
        }
        resolvedNodeId = candidates[0]!.id;
      }

      let impact;
      try {
        impact = graph.getImpact(resolvedNodeId);
      } catch {
        console.error(`Node '${nodeId}' not found in graph.`);
        process.exit(1);
      }

      if (impact.affected.length === 0) {
        console.log(`No nodes affected by changes to '${nodeId}'.`);
        return;
      }

      const displayId = resolvedNodeId !== nodeId ? `${nodeId} (${resolvedNodeId})` : nodeId;
      console.log(`Impact analysis for node '${displayId}':`);
      console.log(`${impact.affected.length} affected node(s):\n`);

      // Group by type
      const byType = new Map<string, typeof impact.affected[0][]>();
      for (const node of impact.affected) {
        const group = byType.get(node.type) ?? [];
        group.push(node);
        byType.set(node.type, group);
      }

      for (const [type, nodes] of byType) {
        console.log(`  ${type}:`);
        for (const node of nodes) {
          const label = "name" in node ? (node as { name: string }).name : node.id;
          console.log(`    - ${label} (${node.id})`);
        }
      }
    });

  // --- amble graph query ---
  graph
    .command("query")
    .description("Query the spec graph by module name")
    .requiredOption("--module <name>", "Module name to query")
    .option("--dir <path>", "Project root directory", ".")
    .option("--project <name>", "Registered project name (alternative to --dir)")
    .action(async (options: { module: string; dir: string; project?: string }) => {
      const specsDir = join(resolveProjectDir(options), "specs");
      const featureNames = readFeatureList(specsDir);

      if (featureNames.length === 0) {
        console.log("No features found. Run `amble graph rebuild` first.");
        return;
      }

      const builder = createSpecGraphBuilder();
      for (const featureName of featureNames) {
        try {
          const fragment = readFragment(specsDir, featureName);
          builder.addFragment(fragment);
        } catch {
          // Skip missing fragments
        }
      }

      const graph = builder.build();
      const result = graph.queryByModule(options.module);

      if (result.nodes.length === 0) {
        console.log(`No nodes found for module '${options.module}'.`);
        return;
      }

      console.log(`Query results for module '${options.module}':`);
      console.log(`${result.nodes.length} node(s), ${result.edges.length} edge(s)\n`);

      // Group by type
      const byType = new Map<string, typeof result.nodes[0][]>();
      for (const node of result.nodes) {
        const group = byType.get(node.type) ?? [];
        group.push(node);
        byType.set(node.type, group);
      }

      for (const [type, nodes] of byType) {
        console.log(`  ${type}:`);
        for (const node of nodes) {
          const label = "name" in node ? (node as { name: string }).name : node.id;
          console.log(`    - ${label}`);
        }
      }
    });
}
