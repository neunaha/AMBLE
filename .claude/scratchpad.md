# Scratchpad

Working notes, ideas, and temporary context for the current session.

## Commit Sequence Counter
**Next: AMBLE-078**

## Current Session (2026-05-04)
- Phase 0: MERGED to main
- Phase 1: MERGED to main — 172 tests, 32 commits (AMBLE-003 through AMBLE-037), UAT 14/14 passed
- Phase 2: ✅ COMPLETE — 314 tests, 18 commits (AMBLE-038 through AMBLE-055)

## Phase 2 Workers — DONE
- **worker-graph** (Claws term 8 — CLOSED): 12 commits AMBLE-038→049
  - UUID-based parser IDs, readFragment+migration, index-writer, cross-refs-writer
  - core/graph/: SpecGraph, traversal, contradiction detection
  - cli/commands/graph.ts: rebuild + impact + query
- **worker-saci** (Claws term 9 — CLOSED): 6 commits AMBLE-050→055
  - core/saci/: ChangeSet, ConsistencyChecker (3 rules), AtomicWriter (crash-safe)
  - 44 tests in tests/saci.test.ts

## Phase 2 Final Stats
- Tests: 314 passing / 0 failing (17 test files)
- TypeScript: 0 errors
- Commits: AMBLE-038 through AMBLE-055 (18 commits)
- Branch: feat/phase-2-graph-engine (atop feat/project-management)

## Phase 3 (partial) — AMBLE-063..065 (2026-05-07)
- ✅ AMBLE-063 — Phase 3 govern+SNF+classify+validate (379 tests)
- ✅ AMBLE-064 — fix(core/govern): tighten classifier — multi-word phrases + confidence floor
  - Rules now use specific multi-word phrases (login flow, payment gateway) not single words
  - MIN_CONFIDENCE_TO_ACCEPT gate prevents weak matches winning tier
  - Over-classification result: 0 Critical, 7 Important, 11 Standard, 1 Routine (was 17/2/0/0)
- ✅ AMBLE-065 — fix(snf, edge-builder): BCSF uses constraint.appliesTo, not exact text match
  - Edge-builder: Then-step→constraint edges via appliesTo (not step.text === rule exact match)
  - BCSF checker: checks constraint.appliesTo directly (source of truth, not derived REFERENCES edges)
  - Average BCSF score: 5/100 → 25/100 on tradeintelv1 (381 tests, 0 TS errors)
- core/govern/: RiskTier rules + classifier (Critical/Important/Standard/Routine)
- core/snf/: 1SNF+2SNF+3SNF+BCSF checker, scorer (0-100), suggestions
- CLI: amble classify, amble spec validate

## Codebase Anti-Patterns (AMBLE-064/065 root causes — avoid going forward)
1. **Exact text match across independently-generated content** (fixed in AMBLE-065)
   - Never: `step.text === constraint.rule` for AI-generated data
   - Always: use structural IDs / appliesTo arrays for semantic wiring
2. **Single-word keyword matching for domain-specific classifiers** (fixed in AMBLE-064)
   - Never: match `auth`, `transaction`, `financial` as Critical signals in a fintech app
   - Always: use multi-word phrases (`login flow`, `payment gateway`) — domain vocabulary is not a risk signal
3. **High-confidence label without verifying the evidence chain exists**
   - BCSF was marked "HIGH confidence" but relied on REFERENCES edges that were never created
   - Always verify end-to-end with real AI-generated data before declaring a check high-confidence

## Phase 2 Final Stats (COMPLETE — 2026-05-04)
- Commits: AMBLE-038→061 (24 commits on feat/phase-2-graph-engine)
- Tests: 341 passing (18 test files: 17 unit + 1 integration)
- TypeScript: 0 errors
- PR #6: https://github.com/divyansh2508/AMBLE/pull/6 (open, pending squash-merge)

## Phase 3+4 — FULLY COMPLETE (2026-05-07)
- ✅ AMBLE-068 — adversarial review engine + `amble review <file>` CLI
- ✅ AMBLE-069 — MCP server v0.1 (3 tools: get_specs_for_module, get_impact_analysis, get_constraints)
- ✅ AMBLE-071 — audit logger + health dashboard (core/observe/, amble observe command)
- ✅ AMBLE-073 — Tier 1 verification pipeline + `amble verify` CLI (20 tests)
- ✅ AMBLE-074 — MCP get_agent_work_order (AWO) tool — spec + constraints + verification criteria
- ✅ AMBLE-075 — Critical tier 2-pass sequential adversarial review (compliance + adversarial pass + merge)
- ✅ AMBLE-076 — `amble observe generate` — observability contracts YAML from spec constraints
- Branch: feat/phase-4-mcp-review
- Stats: 469 tests (451 amble + 18 mcp), 0 TS errors
- Comments audit: JSDoc on all exported functions ✓

## Next Actions
1. ⬜ PR for feat/phase-4-mcp-review → main
2. ⬜ Phase 5: SIE + COA + Ecosystem

## Git auth note
Active gh account is ailab-dev0 (no push access to divyansh2508/AMBLE).
To push: `gh auth switch --user divyansh2508` then `git push -u origin feat/phase-2-graph-engine`
Or: `! git push -u origin feat/phase-2-graph-engine` after switching accounts.

---
