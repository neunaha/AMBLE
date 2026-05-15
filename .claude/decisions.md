# Decisions

Architectural and strategic decisions made during AMBLE development.

## ADR-001: Parallel Tracks (Tool + Paper)
**Status:** Accepted
**Decision:** Tool and research paper developed independently in parallel.
**Why:** Neither should block the other. Paper can use manual pilot data; tool is a separate engineering effort.

## ADR-002: Platform Architecture with Killer-Feature-First Sequencing
**Status:** Accepted
**Decision:** Library-first platform (`amble` + `@amble/mcp`) with spec generation shipped first.
**Alternatives rejected:** Monolithic CLI, pure platform, pure trojan horse, enterprise SaaS, methodology-only.
**Why:** Meets developers where they are. MCP server enables invisible adoption. Spec generation proves value before demanding workflow change.

## ADR-003: 2 Packages, Not 5 (Conway's Law)
**Status:** Accepted
**Decision:** MVP ships `amble` (core + parser + CLI) and `@amble/mcp` (server). Split to more packages at Growth stage.
**Why:** 1 developer = 1-2 packages. 5 packages creates artificial separation and overhead without team-structure benefit.

## ADR-004: Fragmented Graph Storage
**Status:** Accepted
**Decision:** Per-feature JSON fragments instead of single `graph.json`. Cross-feature edges in `cross-refs.json`.
**Why:** Single graph file causes merge conflicts on concurrent edits and O(n) parse for single-node queries. Fragments reduce merge conflicts by ~90%.

## ADR-005: Honest SACI Scope
**Status:** Accepted
**Decision:** v0.1 delivers Atomicity + Consistency (application-level). v0.2 adds Isolation (fragment-based). Durability via git from day one.
**Why:** Git is not a database. It doesn't provide transactional isolation. Being honest about what each version delivers prevents overpromising.

## ADR-006: LLM Cost Guardrails
**Status:** Accepted
**Decision:** `--offline`, `--dry-run`, `--budget` flags on all LLM-dependent commands. Spend tracking in `usage.json`.
**Why:** Uncontrolled API calls can cause bill shock. CI/CD integration requires graceful degradation when LLM is unavailable.

## ADR-007: Schema Versioning from Day One
**Status:** Accepted
**Decision:** All graph storage files include `schema_version` field. Migration runner on AMBLE version upgrade.
**Why:** Avoids "migration hell" when graph format evolves between versions.

## ADR-008: `amble graph rebuild` as Core Command
**Status:** Accepted
**Decision:** Reconstruct full graph from raw `.feature` files as a first-class CLI command.
**Why:** The graph is computed data, not primary data. `.feature` files are the source of truth. Corruption recovery must be built-in.

## ADR-013: Claude Agent SDK for Anthropic Adapter (not raw SDK)
**Status:** Accepted
**Decision:** The Anthropic adapter in `core/llm/` uses Claude Agent SDK (`@anthropic-ai/agent-sdk`) instead of the raw `@anthropic-ai/sdk`. OpenAI and Ollama adapters stay lightweight (raw SDK / HTTP).
**Why:** Phase 1 only needs simple chat() calls — Agent SDK can do this. But Phase 4 needs MCP support, tool use, and agent orchestration for adversarial review and the MCP server. Agent SDK provides all of this natively. Using it from day one means Phase 4 doesn't require ripping out and replacing the Anthropic adapter. The `LLMGateway` interface stays provider-agnostic — other modules never know Agent SDK exists underneath.
**Evolution path:** Phase 1: chat(). Phase 4: MCP + tool use + multi-step agents. Post-v1.0: full intent enrichment orchestration (ADR-012).

## ADR-012: AMBLE as the Intent Enrichment Layer for AI Coding Agents
**Status:** Accepted
**Decision:** AMBLE's endgame is not a standalone CLI tool — it is the intelligence layer that sits between developer intent and AI agent execution, making every AI coding agent better. The Spec Graph serves as externalized project memory, the SIE learns developer patterns, and the MCP server + Claude Code hooks deliver enriched context invisibly.
**Integration target:** A Claude Code hook pipeline that intercepts developer prompts, enriches them with Spec Graph context + learned patterns + governance classification, and delivers structured Agent Work Orders to the AI agent — all before the agent processes the prompt. The developer types 2 words, the agent receives a full specification.
**Why:** The bottleneck in AI-assisted development is not model capability — it's input quality. Every team has updated their AI tools but not their methodology for instructing those tools. AMBLE fills this gap as the prompt engineering harness that automates what expert prompt engineers do manually.
**Components involved:** MCP server (context delivery), Spec Graph (project memory), SIE (pattern learning), Three-Layer Spec Architecture (structured output), Claude Code hooks (invisible integration).
**Evolution path:** Phase 4 (MCP server) enables "agent queries specs." Phase 5 (SIE) enables "system learns patterns." Post-v1.0: the hook integration that composes both into automatic intent enrichment.

## ADR-009: cross-refs.json as Computed Index, Not Source of Truth
**Status:** Accepted
**Decision:** Each feature's `fragment.json` stores its own outgoing cross-feature edges. `cross-refs.json` is a computed index rebuilt from fragments — if deleted, zero data loss.
**Why:** The original design had `cross-refs.json` as a single shared file that every cross-feature operation writes to. In a team with 5 developers and 500 features, this becomes the same merge conflict magnet that the fragmented design was supposed to eliminate. Making it computed eliminates write contention entirely.

## ADR-010: Centralized LLM Gateway (`core/llm/`)
**Status:** Accepted
**Decision:** All LLM API calls MUST go through `core/llm/`. No module is allowed to import Anthropic/OpenAI/Ollama SDKs directly.
**Why:** Multiple modules need LLM access (generate, review, snf, sie, govern). Without a centralized gateway, cost tracking (`--budget`), offline mode (`--offline`), and spend logging (`usage.json`) cannot be enforced consistently. One module bypassing the gateway breaks all guardrails.
**Enforcement:** Added to `forbidden-patterns.md`: "Never import LLM provider SDKs directly."

## ADR-011: Extension Interfaces Defined in Phase 1
**Status:** Accepted
**Decision:** Define `GenerationContext`, `ValidationPipeline`, `LLMGateway`, and `PluginRegistry` TypeScript interfaces in Phase 1 before building any modules.
**Why:** If `generate/` is built with hardcoded prompts, Phase 5's SIE integration requires breaking open and refactoring it. Defining interfaces costs zero lines of behavior code but provides clean extension points. Like electrical conduit in walls — costs nothing during construction, prevents tearing walls open later.

## ADR-014: Deterministic Edge IDs for Cross-Feature Edges
**Status:** Accepted
**Decision:** `buildCrossFeatureEdges()` generates IDs as `cross-ref-{entityName}-{srcFeatureNodeId}-{tgtFeatureNodeId}` rather than `randomUUID()`.
**Why:** `amble graph rebuild` is a nuclear recovery command — run anytime. Random UUIDs would rewrite every `fragment.json` with new edge IDs on every rebuild, creating hundreds of meaningless git diff lines and making `git blame` useless for cross-ref history. Deterministic IDs are idempotent: rebuild leaves fragment.json unchanged when the semantic graph is unchanged.

## ADR-016: Graph Visualizer Server-Side Cache (mtime-based)
**Status:** Accepted
**Decision:** `tools/graph-viz/server.js` keeps a single `graphCache = Map<projectName, {graph, specTexts, cachedAt}>` in Node.js process memory. On every `/api/graph` request, the server stats all `fragment.json` files to find the latest mtime; if `cachedAt >= latestMtime`, it returns the cached graph without re-reading files.
**Why:** Without caching, every graph request did synchronous `readFileSync` on every fragment and re-ran the full graph builder. With 30+ features, this caused multi-second blocking on the JS main thread — enough to trigger the Chrome "Page Unresponsive" dialog. The mtime stat check is ~10ms; the full rebuild is ~400ms+ per project.
**Trade-offs:** Cache is invalidated on `POST /api/rebuild` (explicit bust). Cache lives in-process — server restart clears it, which is fine since it rebuilds on next request. specText is stored separately in `cached.specTexts` and never included in the main graph payload.

## ADR-017: Lazy specText Loading via /api/graph/spec
**Status:** Accepted
**Decision:** The main `/api/graph` endpoint returns graph structure only (nodes, edges, features) — it never embeds the raw Gherkin source text in the response. A separate `/api/graph/spec?project=X&feature=Y` endpoint serves the `.feature` file content on-demand. The client only calls this endpoint when the user clicks a feature node.
**Why:** A project with 50 features and 8 KB each = 400 KB added to every graph request, inflating it 3–10× and delaying the initial render. Spec text is only needed one feature at a time. Lazy loading eliminates this overhead while keeping the feature-panel UX identical. The client also caches spec text in a `Map<featureName, Promise<string>>` so second clicks are free.

## ADR-018: Smart Auto-Layout (Cola → CoSE → Breadthfirst by node count)
**Status:** Accepted
**Decision:** The visualizer's default layout is "auto", which calls `chooseLayout(visibleNodeCount)`: <120 nodes → cola (physics, capped at 1000ms), 120–400 → cose (RAF-based, non-blocking), >400 → breadthfirst. Cola's `maxSimulationTime` was reduced from 4000ms to 1000ms.
**Why:** WebCola runs a synchronous physics simulation on the JS main thread. At 4000ms max with 200+ nodes, it locks the browser for 4+ seconds — enough for Chrome to show "Page Unresponsive." CoSE uses `requestAnimationFrame` so it yields between ticks, keeping the UI responsive regardless of node count. Breadthfirst is purely geometric (no physics) and is effectively instant. The 120-node threshold was chosen empirically: cola is aesthetically superior for small graphs; cose handles medium graphs without browser lock.

## ADR-019: Default Node Visibility — Feature + Scenario Only
**Status:** Accepted
**Decision:** On initial load, the visualizer shows only `feature` and `scenario` nodes. Entity, step, constraint, and interface nodes are hidden by default. Users can toggle visibility via the legend checkboxes.
**Why:** A project with 20 features, 4 scenarios each, 5 entities each = 120 entity nodes alone. Showing all node types by default creates an overwhelming hairball graph with >400 nodes and >1000 edges. The most useful overview is the feature-to-scenario structure. Detailed node types are opt-in after the user has oriented themselves.

## ADR-015: Reverse-Only Impact Traversal with Type Filter
**Status:** Accepted
**Decision:** `getImpact()` in `spec-graph.ts` follows only **inEdges** of types `REFERENCES`, `SHARES_STATE_WITH`, `REQUIRES`, `PRECEDES` — no outEdges, no `CONTAINS`.
**Why:** `buildIntraFeatureEdges()` never creates `DEPENDS_ON` edges (the original filter type) — it creates `REFERENCES` and `SHARES_STATE_WITH`. The reverse-only approach answers the product question: "if I change node X, what directly references X and might break?" `CONTAINS` is excluded because a scenario containing a step does not "break" when the step changes — the step is inside the scenario. `Set<string>` is used (not `Set<EdgeType>`) to allow `REQUIRES`/`PRECEDES` without requiring them in the EdgeType union.

---

## ADR-021: BCSF Traceability via constraint.appliesTo (2026-05-07)
**Status:** Accepted
**Decision:** BCSF check uses `constraint.appliesTo` as the source of truth for scenario coverage (not REFERENCES edges). Edge-builder wires Then-phase steps to constraints via `appliesTo` matching (not exact text match).
**Root cause fixed:** Original design required `step.text === constraint.rule` (exact string match) to create REFERENCES edges. AI generates constraints as declarative rules ("balance must not go negative") and Then steps as observable outcomes ("the account balance is unchanged") — same semantics, completely different text. Zero edges → false 0/100 BCSF scores.
**Anti-pattern documented:** Never rely on exact text equality across independently-generated content. Use structural relationships (IDs, appliesTo arrays).

## ADR-022: Multi-Word Phrases for Governance Classification (2026-05-07)
**Status:** Accepted
**Decision:** All Critical/Important tier rules in `core/govern/rules.ts` use multi-word domain-specific phrases (e.g., "login flow", "payment gateway", "authentication service"). Single generic words (auth, transaction, financial, session) are forbidden as classification keywords.
**Root cause fixed:** Single-word keywords triggered Critical for every feature in a fintech/trading app because domain vocabulary appears as preconditions everywhere ("Given the user is authenticated"). Result: 17/19 features Critical (false positive).
**Anti-pattern documented:** Domain vocabulary is not a risk signal. Governance keywords must describe "this feature IS an auth/payment feature" not "this feature USES auth/payment as a dependency."

## ADR-020: Classifications as Computed Index (2026-05-07)
**Status:** Accepted
**Decision:** Classifications stored as `specs/.amble/classifications.json` — a computed index, same pattern as `cross-refs.json`. Never a source of truth; always rebuildable from fragments.
**Why:** Consistent with fragmented storage architecture. Avoids merge conflicts — each `amble classify` run regenerates from fragments. SNF violations at severity `error` only for definitive 1SNF/BCSF; 2SNF/3SNF are `warning` (best-effort heuristics). Logger writes to stderr only, gated by `AMBLE_DEBUG` env var (not stdout, which belongs to CLI output).

---

## ADR-023: Claude-Code-only LLM Backend via `claude -p` (2026-05-15)

**Status:** Accepted

**Decision:** AMBLE's LLM gateway invokes the local `claude -p --output-format json` subprocess for every LLM call. Multi-provider HTTP code (OpenAI, Ollama, raw Anthropic) is retired. Auth becomes zero-config — AMBLE inherits whatever auth the local Claude Code binary uses (Pro/Max subscription, ANTHROPIC_API_KEY, Bedrock, Vertex). **Model selection is fully delegated to the Claude Code session** — AMBLE does not pass `--model`; the active Claude Code model (configured by the user) is used automatically.

**Implementation:** `child_process.spawn('claude', ['-p', '--output-format', 'json'])`; prompt piped to stdin; stdout JSON parsed for `{ result, total_cost_usd, usage }`. LLMGateway interface unchanged (testability). `--offline` keeps template-generation path. `--dry-run` becomes 'list what would run' (no pre-call cost estimate possible). `--budget` becomes post-hoc accumulation from `cost_usd` in each response.

**Why:** Matches AMBLE's adoption story — works only when Claude Code is installed, which is the whole point. Zero auth/config friction. Cost lands on user's Claude Code account, one billing surface. Eliminates ~250 lines of provider HTTP code.

**Supersedes/affects:**
- ADR-002 (Platform Architecture): REINTERPRETED — "multi-host via MCP" replaces "multi-provider via SDK." Adoption breadth comes from MCP protocol support (Claude Code, Cursor, Cline, Continue, JetBrains AI), not from multi-SDK adapters.
- ADR-006 (LLM Cost Guardrails): SCOPE-REDUCED — pre-call cost estimation impossible (`claude -p` doesn't expose pre-call tokenization). Post-hoc tracking via `cost_usd` in response remains. `--budget` still enforced between calls.
- ADR-010 (Centralized LLM Gateway): NARROWED — gateway interface stays, but now wraps a single backend. No provider dispatch.
- ADR-013 (Claude Agent SDK for Anthropic adapter): RETIRED — Agent SDK not used. `claude -p` subprocess chosen instead. Reason: piggybacks on Claude Code's local auth without an API key; supported officially per Anthropic docs.
