# Example: AMBLE-Enriched Claws Worker Mission

This example shows how a Claws worker agent uses AMBLE's MCP tools for
context-aware, constraint-verified implementation.

## Prerequisites
- Claws v0.8+ installed
- AMBLE initialized (`amble init`)
- Both MCP servers registered in `.mcp.json` (see root README)

## Pattern

1. Worker boots and calls `get_agent_work_order({ module: "<feature>" })`
2. AWO returns: scenarios, constraints, risk tier, verification criteria
3. Worker implements against the scenarios; constraints are hard gates
4. Worker runs the AWO's verification checklist before signaling done
5. Worker calls `claws_done()` — orchestrator sees completion

See `mission-template.md` for the exact mission text.
