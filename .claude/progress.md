# Progress

## Completed
- [x] Research documentation finalized (7 novel contributions, 27 metrics)
- [x] Execution plan created and architecture-reviewed
- [x] GitHub repo initialized and pushed (https://github.com/ailab-dev0/AMBLE)
- [x] CLAUDE.md created
- [x] Principal Software Architect skill installed as global plugin

## Completed
- [x] Phase 0: Scaffold TypeScript monorepo (PR #1 — merged to main)
- [x] Phase 1: AI-Mediated Spec Generation (PR #2 — merged to main) — 150 tests, 30 commits, UAT 14/14 passed

## Phase 2: Spec Graph Engine + SACI — COMPLETE (2026-05-04)
- [x] GS-BDD SpecGraph (6 node types, 9 edge types, BFS impact traversal, module query)
- [x] Fragmented storage: fragment.json, cross-refs.json (computed index), index-writer
- [x] SACI v0.1: AtomicWriter (crash-safe), ConsistencyChecker (3 rules), ChangeSet
- [x] CLI: `amble graph rebuild`, `graph impact`, `graph query`, `--project` selector
- [x] Per-project credential helper (.git/config) — AMBLE always uses divyansh2508 account
- [x] Graph visualizer (tools/graph-viz): server cache + smart auto-layout (AMBLE-061)
- [x] 15 CLI integration tests (amble init → rebuild → impact → query end-to-end)
- **Stats:** 341 tests passing, 24 commits (AMBLE-038→061), 0 TS errors
- **PR:** https://github.com/divyansh2508/AMBLE/pull/6 (feat/phase-2-graph-engine → main)
- **Next:** squash-merge PR #6, tag v0.2.0

## Phase 3: Quality Scoring + Governance — COMPLETE (2026-05-07)
- [x] AMBLE-063: governance classifier + SNF checker (1SNF/2SNF/3SNF/BCSF) + `amble classify` + `amble spec validate`
- [x] AMBLE-064: fix over-classification — multi-word phrases + MIN_CONFIDENCE_TO_ACCEPT gate
- [x] AMBLE-065: fix BCSF 0/100 — constraint.appliesTo as source of truth, not exact text match
- [x] AMBLE-073: `amble verify` — Tier 1 verification pipeline (ESLint/TSC/tests/Semgrep), parallel execution, pass/fail gate
  - `core/verify/pipeline.ts` — parallel subprocess runner, finding parser, timeout handling
  - `core/verify/presets.ts` — typescript / javascript / minimal presets
  - `cli/commands/verify.ts` — auto-detect preset, `--dry-run`, exit codes 0/1
  - JSDoc on all exported functions; 15+ tests
- **Stats:** 451 tests passing, 0 TS errors

## Phase 4: AI Agent Integration + Adversarial Review — COMPLETE (2026-05-07)
- [x] AMBLE-068: `amble review <file>` adversarial review — tier-based (offline/dry-run/live), file→spec linking
- [x] AMBLE-069: `@amble/mcp` MCP Server — 3 tools wired into Claude Code
- [x] AMBLE-071: `amble observe` — audit logger + 6-metric SLO health dashboard
- [x] AMBLE-074: `get_agent_work_order` MCP tool — AWO (spec + constraints + verification criteria + traceability)
  - Reads `classifications.json` for risk tier; generates tier-specific verification checklist
  - 3 new AWO tests in `packages/mcp/tests/server.test.ts`
- [x] AMBLE-075: Critical tier sequential deepening — 2-pass adversarial review
  - Pass 1: spec compliance check; Pass 2: adversarial "find what Pass 1 missed"
  - Deduplicates findings by description overlap; merges both passes
- [x] AMBLE-076: `amble observe generate` → `observability.amble.yaml`
  - Reads Performance/Security constraint nodes from Spec Graph
  - Generates tool-agnostic YAML (metric, threshold, violation_definition, traces_to, severity)
- **Stats:** 469 tests passing (451 amble + 18 mcp), 9 commits (AMBLE-068..076), 0 TS errors
- **Branch:** feat/phase-4-mcp-review

## Upcoming
- [ ] Phase 5: SIE + COA + Ecosystem (Days 27-35)

---

## ADR-023 Pivot — Claude-Code-only LLM Backend (2026-05-15)

**Branch:** feat/pivot-claude-code-native  
**Status:** Complete — all commits landed, tests green

**Commits:**
- AMBLE-087 (5ab20a1) — ADR-023 + forbidden-patterns rule swap
- AMBLE-088 (88eb50e) — ClaudeCodeGateway: claude -p subprocess
- AMBLE-089 (09c8cde) — Drop provider/apiKey/ollamaUrl + fix CLI consumers
- AMBLE-090 (13b62cd) — Remove classifyFeature orphan
- AMBLE-091 (96d83c9) — Rewrite llm-gateway.test.ts + govern/config tests

**Result:** 490 tests passing. Multi-provider HTTP adapters (OpenAI, Ollama, raw Anthropic) retired. Auth zero-config via Claude Code.

---
