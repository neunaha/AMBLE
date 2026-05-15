---
name: amble-graph
description: Build (or rebuild) the AMBLE Spec Graph from .feature files
---

# /amble-graph

Run `amble graph rebuild` via Bash. This reconstructs the typed Spec Graph (6 node types, 9 edge types) from raw `.feature` files. Safe to run any time — it's the nuclear recovery option, idempotent.

## Report

- Node count, edge count, feature count
- Elapsed time (should be <2s for a typical project)
- If `cross-refs.json` was regenerated, mention that the index is current

## Suggest next

If the graph rebuilt cleanly, suggest:
- `amble graph query --module <name>` to find specs for a module
- `amble graph impact <node-id>` to see what depends on a node
