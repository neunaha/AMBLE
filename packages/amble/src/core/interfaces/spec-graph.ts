/**
 * SpecGraph — read-only query API for the GS-BDD graph engine.
 * Defined in Phase 2; used by core/graph/ (engine), core/saci/ (consistency
 * checks), core/snf/ (Phase 3), and core/review/ (Phase 4).
 * core/graph/ implements this; SACI imports only this interface — never the impl.
 */

import type { SpecNode, GraphEdge, SpecFragment } from "./spec-types.js";

export interface GraphQueryResult {
  readonly nodes: readonly SpecNode[];
  readonly edges: readonly GraphEdge[];
}

export interface ImpactResult {
  readonly rootNodeId: string;
  readonly affected: readonly SpecNode[];
  readonly paths: readonly GraphEdge[][];
}

export interface ContradictionResult {
  readonly entityName: string;
  readonly conflictingNodes: readonly SpecNode[];
  readonly edges: readonly GraphEdge[];
}

export interface SpecGraph {
  readonly nodeCount: number;
  readonly edgeCount: number;
  readonly featureCount: number;

  getNode(id: string): SpecNode | undefined;
  getEdge(id: string): GraphEdge | undefined;
  getNodes(): readonly SpecNode[];
  getEdges(): readonly GraphEdge[];

  getNodesByType(type: SpecNode["type"]): readonly SpecNode[];
  getEdgesByType(type: GraphEdge["type"]): readonly GraphEdge[];

  getOutEdges(nodeId: string): readonly GraphEdge[];
  getInEdges(nodeId: string): readonly GraphEdge[];

  queryByModule(moduleName: string): GraphQueryResult;

  getImpact(nodeId: string): ImpactResult;

  detectContradictions(): readonly ContradictionResult[];

  isAcyclic(): boolean;

  toFragments(): readonly SpecFragment[];
}

export interface SpecGraphBuilder {
  addFragment(fragment: SpecFragment): SpecGraphBuilder;
  addFragments(fragments: readonly SpecFragment[]): SpecGraphBuilder;
  build(): SpecGraph;
}
