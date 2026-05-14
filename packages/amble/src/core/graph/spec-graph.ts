/**
 * SpecGraph implementation — in-memory adjacency-list graph engine for GS-BDD.
 * Implements SpecGraph + SpecGraphBuilder interfaces from core/interfaces/spec-graph.ts.
 */

import type {
  SpecNode,
  GraphEdge,
  SpecFragment,
} from "../interfaces/index.js";
import type {
  SpecGraph,
  SpecGraphBuilder,
  GraphQueryResult,
  ImpactResult,
  ContradictionResult,
} from "../interfaces/index.js";
import { detectGraphContradictions } from "./contradiction.js";
import { logger } from "../../utils/logger.js";

const MODULE = "core/graph/spec-graph";

// ---------------------------------------------------------------------------
// Internal adjacency-list graph structure
// ---------------------------------------------------------------------------

interface FeatureGroup {
  readonly featureName: string;
  readonly nodeIds: ReadonlySet<string>;
}

class SpecGraphImpl implements SpecGraph {
  private readonly nodes: ReadonlyMap<string, SpecNode>;
  private readonly edges: ReadonlyMap<string, GraphEdge>;
  private readonly outEdgesMap: ReadonlyMap<string, ReadonlySet<string>>;
  private readonly inEdgesMap: ReadonlyMap<string, ReadonlySet<string>>;
  private readonly featureGroups: readonly FeatureGroup[];

  constructor(
    nodes: ReadonlyMap<string, SpecNode>,
    edges: ReadonlyMap<string, GraphEdge>,
    outEdgesMap: ReadonlyMap<string, ReadonlySet<string>>,
    inEdgesMap: ReadonlyMap<string, ReadonlySet<string>>,
    featureGroups: readonly FeatureGroup[],
  ) {
    this.nodes = nodes;
    this.edges = edges;
    this.outEdgesMap = outEdgesMap;
    this.inEdgesMap = inEdgesMap;
    this.featureGroups = featureGroups;
  }

  get nodeCount(): number {
    return this.nodes.size;
  }

  get edgeCount(): number {
    return this.edges.size;
  }

  get featureCount(): number {
    return this.getNodesByType("feature").length;
  }

  getNode(id: string): SpecNode | undefined {
    return this.nodes.get(id);
  }

  getEdge(id: string): GraphEdge | undefined {
    return this.edges.get(id);
  }

  getNodes(): readonly SpecNode[] {
    return [...this.nodes.values()];
  }

  getEdges(): readonly GraphEdge[] {
    return [...this.edges.values()];
  }

  getNodesByType(type: SpecNode["type"]): readonly SpecNode[] {
    return [...this.nodes.values()].filter((n) => n.type === type);
  }

  getEdgesByType(type: GraphEdge["type"]): readonly GraphEdge[] {
    return [...this.edges.values()].filter((e) => e.type === type);
  }

  getOutEdges(nodeId: string): readonly GraphEdge[] {
    const edgeIds = this.outEdgesMap.get(nodeId);
    if (!edgeIds) return [];
    return [...edgeIds].map((id) => this.edges.get(id)!).filter(Boolean);
  }

  getInEdges(nodeId: string): readonly GraphEdge[] {
    const edgeIds = this.inEdgesMap.get(nodeId);
    if (!edgeIds) return [];
    return [...edgeIds].map((id) => this.edges.get(id)!).filter(Boolean);
  }

  queryByModule(moduleName: string): GraphQueryResult {
    const lowerQuery = moduleName.toLowerCase();

    // Find all feature nodes whose name contains the module name
    const matchingFeatures = [...this.nodes.values()].filter(
      (n) => n.type === "feature" && n.name.toLowerCase().includes(lowerQuery),
    );

    if (matchingFeatures.length === 0) {
      logger.debug(MODULE, "queryByModule: no matching features", { query: moduleName });
      return { nodes: [], edges: [] };
    }

    // BFS from matching features following outgoing edges
    const visitedNodes = new Set<string>();
    const visitedEdges = new Set<string>();
    const queue: string[] = matchingFeatures.map((n) => n.id);

    for (const nodeId of queue) {
      visitedNodes.add(nodeId);
    }

    let i = 0;
    while (i < queue.length) {
      const nodeId = queue[i++]!;
      for (const edge of this.getOutEdges(nodeId)) {
        visitedEdges.add(edge.id);
        if (!visitedNodes.has(edge.target)) {
          visitedNodes.add(edge.target);
          queue.push(edge.target);
        }
      }
    }

    const resultNodes = [...visitedNodes].map((id) => this.nodes.get(id)!).filter(Boolean);
    const resultEdges = [...visitedEdges].map((id) => this.edges.get(id)!).filter(Boolean);

    logger.debug(MODULE, "queryByModule", { query: moduleName, matchedFeatures: matchingFeatures.length, resultNodes: resultNodes.length });
    return { nodes: resultNodes, edges: resultEdges };
  }

  getImpact(nodeId: string): ImpactResult {
    if (!this.nodes.has(nodeId)) {
      throw new Error(`Node '${nodeId}' not found in graph`);
    }

    // Reverse BFS following inEdges — find all nodes that depend on nodeId
    const visited = new Set<string>();
    const queue: string[] = [nodeId];
    // Track the edge that led to each node (for path reconstruction)
    const predecessorEdge = new Map<string, GraphEdge>();

    visited.add(nodeId);

    // Edge types that represent "references/depends on" relationships for impact traversal
    const IMPACT_EDGE_TYPES = new Set<string>(["REFERENCES", "SHARES_STATE_WITH", "REQUIRES", "PRECEDES"]);

    let i = 0;
    while (i < queue.length) {
      const currentId = queue[i++]!;
      for (const edge of this.getInEdges(currentId)) {
        if (!IMPACT_EDGE_TYPES.has(edge.type)) continue;
        if (!visited.has(edge.source)) {
          visited.add(edge.source);
          predecessorEdge.set(edge.source, edge);
          queue.push(edge.source);
        }
      }
    }

    // Collect affected nodes (all except the root)
    const affected = [...visited]
      .filter((id) => id !== nodeId)
      .map((id) => this.nodes.get(id)!)
      .filter(Boolean);

    // Build paths: for each affected node, trace back to root
    const paths: GraphEdge[][] = [];
    for (const affectedNode of affected) {
      const path: GraphEdge[] = [];
      let current = affectedNode.id;
      while (current !== nodeId) {
        const edge = predecessorEdge.get(current);
        if (!edge) break;
        path.push(edge);
        current = edge.target; // edge goes source→target; we traced source→root
      }
      if (path.length > 0) {
        paths.push(path.reverse());
      }
    }

    logger.debug(MODULE, "getImpact", { nodeId, affected: visited.size - 1 });
    return { rootNodeId: nodeId, affected, paths };
  }

  isAcyclic(): boolean {
    // DFS with white(0)/grey(1)/black(2) coloring
    const WHITE = 0, GREY = 1, BLACK = 2;
    const color = new Map<string, number>();

    for (const nodeId of this.nodes.keys()) {
      color.set(nodeId, WHITE);
    }

    const dfs = (nodeId: string): boolean => {
      color.set(nodeId, GREY);

      for (const edge of this.getOutEdges(nodeId)) {
        const targetColor = color.get(edge.target) ?? WHITE;
        if (targetColor === GREY) {
          return false; // back edge → cycle detected
        }
        if (targetColor === WHITE) {
          if (!dfs(edge.target)) return false;
        }
      }

      color.set(nodeId, BLACK);
      return true;
    };

    for (const [nodeId, c] of color) {
      if (c === WHITE) {
        if (!dfs(nodeId)) return false;
      }
    }

    return true;
  }

  detectContradictions(): readonly ContradictionResult[] {
    return detectGraphContradictions(this);
  }

  toFragments(): readonly SpecFragment[] {
    // Rebuild fragments from stored feature group mappings
    const result: SpecFragment[] = [];

    for (const group of this.featureGroups) {
      const groupNodeIds = group.nodeIds;
      const groupNodes = [...groupNodeIds]
        .map((id) => this.nodes.get(id)!)
        .filter(Boolean);

      // Determine intra-feature vs cross-feature edges
      const intraEdges: GraphEdge[] = [];
      const crossRefs: GraphEdge[] = [];

      for (const edge of this.edges.values()) {
        const sourceInGroup = groupNodeIds.has(edge.source);
        const targetInGroup = groupNodeIds.has(edge.target);

        if (sourceInGroup && targetInGroup) {
          intraEdges.push(edge);
        } else if (sourceInGroup && !targetInGroup) {
          crossRefs.push(edge);
        }
      }

      result.push({
        schema_version: 1,
        amble_version: "0.1.0",
        feature: group.featureName,
        nodes: groupNodes,
        edges: intraEdges,
        cross_refs: crossRefs,
      });
    }

    return result;
  }
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

class SpecGraphBuilderImpl implements SpecGraphBuilder {
  private readonly nodeMap = new Map<string, SpecNode>();
  private readonly edgeMap = new Map<string, GraphEdge>();
  private readonly featureGroups: FeatureGroup[] = [];

  addFragment(fragment: SpecFragment): SpecGraphBuilder {
    // Track which node IDs belong to this feature
    const nodeIds = new Set<string>();

    for (const node of fragment.nodes) {
      if (!this.nodeMap.has(node.id)) {
        this.nodeMap.set(node.id, node);
      }
      nodeIds.add(node.id);
    }

    for (const edge of fragment.edges) {
      if (!this.edgeMap.has(edge.id)) {
        this.edgeMap.set(edge.id, edge);
      }
    }

    for (const edge of fragment.cross_refs ?? []) {
      if (!this.edgeMap.has(edge.id)) {
        this.edgeMap.set(edge.id, edge);
      }
    }

    // Only add a feature group if not already present
    if (!this.featureGroups.some((g) => g.featureName === fragment.feature)) {
      this.featureGroups.push({ featureName: fragment.feature, nodeIds });
    }

    return this;
  }

  addFragments(fragments: readonly SpecFragment[]): SpecGraphBuilder {
    for (const fragment of fragments) {
      this.addFragment(fragment);
    }
    return this;
  }

  build(): SpecGraph {
    // Build outEdges and inEdges adjacency maps
    const outEdgesMap = new Map<string, Set<string>>();
    const inEdgesMap = new Map<string, Set<string>>();

    // Ensure all nodes have entries
    for (const nodeId of this.nodeMap.keys()) {
      if (!outEdgesMap.has(nodeId)) outEdgesMap.set(nodeId, new Set());
      if (!inEdgesMap.has(nodeId)) inEdgesMap.set(nodeId, new Set());
    }

    for (const edge of this.edgeMap.values()) {
      if (!outEdgesMap.has(edge.source)) outEdgesMap.set(edge.source, new Set());
      if (!inEdgesMap.has(edge.target)) inEdgesMap.set(edge.target, new Set());
      outEdgesMap.get(edge.source)!.add(edge.id);
      inEdgesMap.get(edge.target)!.add(edge.id);
    }

    // Freeze into readonly maps
    const frozenOut = new Map<string, ReadonlySet<string>>(outEdgesMap);
    const frozenIn = new Map<string, ReadonlySet<string>>(inEdgesMap);

    logger.debug(MODULE, "Graph built", { nodes: this.nodeMap.size, edges: this.edgeMap.size, features: this.featureGroups.length });
    return new SpecGraphImpl(
      new Map(this.nodeMap),
      new Map(this.edgeMap),
      frozenOut,
      frozenIn,
      [...this.featureGroups],
    );
  }
}

export function createSpecGraphBuilder(): SpecGraphBuilder {
  return new SpecGraphBuilderImpl();
}
