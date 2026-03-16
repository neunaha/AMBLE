# AMBLE — Execution Plan: From Research to Globally Recognized Project

## Context

AMBLE (Agent-Model-Based Lifecycle Engineering) is a comprehensive SDLC methodology for the agentic AI era, backed by rigorous research documentation with 7 novel contributions, 27 validation metrics, and a clear gap analysis. The goal is to convert this research into TWO parallel deliverables:

1. **A software tool** (`@amble/*`) — open-source CLI + library + MCP server
2. **A research paper** — academic publication with real validation data

These tracks run independently. Neither blocks the other. The tool should be architected for maximum adoption and global recognition.

**Source of truth:** `AMBLE_Complete_Research_Documentation_v2.docx` (the research journey and technical substance)
**Positioning materials:** `AMBLE for Developers.pdf` + `AMBLE for Stakeholders.pdf` (persuasion, pain points, value prop)

---

## Recommended Approach: Platform Architecture + Killer-Feature-First Sequencing

**Architecture:** Library-first platform (`@amble/core`) with thin integration layers (CLI, MCP server, GitHub Action).
**Sequencing:** Ship the single most valuable feature first (AI-mediated spec generation), then expand to graph, verification, intelligence.
**Why this approach:** Meets developers where they are. MCP server gives invisible adoption through AI agents. Library core enables community ecosystem. Killer-feature-first proves value before demanding workflow change.

### Alternatives Considered & Rejected

| Approach | Why Rejected |
|----------|-------------|
| **Monolithic CLI** (v0.1→v1.0 sequential) | High adoption friction — requires developers to change workflow before seeing value |
| **Pure Platform** (everything at once) | Spreads too thin early, delays first usable deliverable |
| **Pure Trojan Horse** (spec generator only) | Risks being perceived as "just a prompt wrapper," delays showcase of novel contributions |
| **Enterprise SaaS** | Contradicts "anyone who codes" philosophy, vendor lock-in |
| **Methodology only (no tool)** | Hard parts (graph, SACI, SNF) require tooling. Stays at "interesting idea" without software |

---

## Architecture: Three-Layer Cake

```
┌─────────────────────────────────────────────────────────┐
│                   INTEGRATION LAYER                      │
│                                                          │
│  @amble/cli        @amble/mcp       @amble/github-action │
│  (developers)      (AI agents)      (CI/CD pipelines)    │
├─────────────────────────────────────────────────────────┤
│                   INTELLIGENCE LAYER                     │
│                                                          │
│  SNF Checker    SACI Engine     Adversarial Review       │
│  (spec quality) (graph txns)   (AI code review)          │
│                                                          │
│  SIE             COA            Governance Classifier     │
│  (feedback loop) (self-pruning) (risk categorization)    │
├─────────────────────────────────────────────────────────┤
│                   FOUNDATION LAYER                        │
│                                                          │
│  Spec Graph Engine    Gherkin Parser    Storage Engine    │
│  (GS-BDD: typed      (Cucumber-based,  (Git-native       │
│   nodes + edges,      extended for      JSON/YAML in      │
│   queries, impact     AMBLE Gherkin     /specs dir)       │
│   analysis)           Principles)                         │
└─────────────────────────────────────────────────────────┘
```

### Key Architectural Decisions

1. **TypeScript monorepo** (pnpm workspaces + Turborepo)
   - NPM distribution: `npm i -g @amble/cli`
   - Largest contributor base, AI tools are JS-native
   - Packages: `@amble/core`, `@amble/parser`, `@amble/cli`, `@amble/mcp`, `@amble/github-action`

2. **Git-native storage** — Spec Graph stored as JSON in `/specs` directory
   - Version-controlled, diffable, reviewable in PRs
   - Zero infrastructure (no database server ever)
   - Specification-as-Code (SaC) made real
   - SACI durability via git history

3. **LLM-agnostic AI layer** — Adapter pattern for LLM calls
   - Support Anthropic, OpenAI, local models via Ollama
   - Never lock in to one provider (honors AMBLE's agent-agnostic principle)
   - Config in `.amble/config.yaml`: choose your provider

4. **MCP server as first-class citizen**
   - AI agents query Spec Graph for relevant specs per module
   - The invisible adoption path — devs don't need CLI if their agent uses MCP
   - Implements the "focused agent queries" capability from GS-BDD research

5. **Plugin architecture for verification**
   - Tier 1 wraps existing tools (ESLint, TypeScript, Semgrep, test runners)
   - Community-extensible via plugin interface
   - Domain templates as installable packages

---

## Mapping 7 Novel Contributions → Tool Features

| Novel Contribution | Tool Module | Package |
|---|---|---|
| 1. AMBLE Framework (6 phases, governance) | Governance Classifier, CLI workflow | `@amble/core` |
| 2. Graph-Structured BDD (GS-BDD) | Spec Graph Engine (nodes, edges, queries, visualization) | `@amble/core` |
| 3. SACI Properties | SACI Engine (atomic changesets, consistency validation, isolation, git-backed durability) | `@amble/core` |
| 4. Specification Normal Forms (1SNF→BCSF) | SNF Checker (quality scoring, violation detection, actionable suggestions) | `@amble/core` |
| 5. AI-Mediated Specification | Spec Generator (intent → Gherkin, AMBLE Gherkin Principles, three-layer compilation) | `@amble/core` + `@amble/cli` |
| 6. Specification Intelligence Engine (SIE) | SIE Module (incident capture, pattern categorization, feedback into spec generation) | `@amble/core` |
| 7. Continuous Overhead Audit (COA) | COA Tracker (five-question audit, component effectiveness metrics, drop candidate flagging) | `@amble/core` |

---

## Tool Track: Execution Phases (AI-Assisted Timeline)

### Phase 0: Scaffold (Days 1-2)
- Initialize TypeScript monorepo (pnpm workspaces + Turborepo)
- Package structure: `packages/core`, `packages/parser`, `packages/cli`, `packages/mcp`
- CI/CD via GitHub Actions (lint, test, build on every PR)
- `amble init` — interactive MVI Checklist walkthrough:
  - Problem statement, primary users, core capabilities, constraints, success criteria
  - Scaffolds `/specs` directory with `.amble/config.yaml`
  - Creates initial Layer 1 intent document from MVI answers

### Phase 1: The Hook — AI-Mediated Spec Generation (Days 3-7)
**Goal: The feature that makes people try AMBLE.**

- **Gherkin Parser** (`@amble/parser`)
  - Build on `@cucumber/gherkin` library (don't reinvent)
  - Extend to extract entity references, constraint patterns, interface mentions
  - Parse into typed AST compatible with Spec Graph nodes

- **Spec Generator** (`@amble/core`)
  - `amble spec generate` — takes plain English intent
  - AI generates principled Gherkin following AMBLE Gherkin Principles:
    - Each scenario tests exactly ONE behavior
    - Domain language, not UI language
    - Declarative over imperative
    - Scenario Outlines with parameterized examples
    - Max 7-8 steps per scenario
  - Built-in completeness checking during generation (Gap 3 solution: merged adversarial review)
  - Three-layer output:
    - Layer 1: Intent (Gherkin features + context)
    - Layer 2: Contract (scenarios + OpenAPI + JSON Schema)
    - Layer 3: Agent Spec (auto-compiled spec.yaml + test harness)

- **Basic Storage**
  - Write specs to `/specs/<feature>/` as `.feature` files + `spec.yaml`
  - Build initial Spec Graph from parsed Gherkin (auto-detect relationships)
  - `amble spec list` / `amble spec show <feature>`

### Phase 2: The Graph — Make It Visible (Days 8-14)
**Goal: The feature that shows AMBLE is fundamentally different from anything else.**

- **Spec Graph Engine** (`@amble/core`)
  - Node types: Feature, Scenario, Step, Entity, Constraint, Interface
  - Edge types: DEPENDS_ON, SHARES_STATE_WITH, CONTRADICTS, REFINES, TRIGGERS, TESTS, TRACES_TO
  - Automatic relationship detection when Gherkin is parsed:
    - Shared entity names → SHARES_STATE_WITH edges
    - Background steps → implicit dependencies
    - Constraint annotations → Constraint nodes with edges to scenarios
  - Query interface: "give me all specs relevant to module X" (graph traversal)
  - Impact analysis: "if I change spec Y, what else is affected?" (transitive edge traversal)
  - Contradiction detection: conflicting constraints on shared entities

- **SACI Engine** (`@amble/core`)
  - **Atomicity:** Change Sets — group of nodes/edges modified together, all-or-nothing commit
  - **Consistency:** Pre-commit validation — no contradictions, complete traceability, interface integrity, acyclicity check
  - **Isolation:** Impact preview before commit — show what a Change Set affects, detect overlap with concurrent changes
  - **Durability:** Git-backed — every committed graph state is a git commit, full history, rollback, branching

- **Graph Visualization**
  - `amble graph visualize` — opens interactive graph in browser
  - D3.js force-directed layout with typed node colors and edge styles
  - Click node → see spec details, connected nodes, impact radius
  - `amble graph impact <node-id>` — CLI output of affected components

### Phase 3: Quality Scoring + Governance (Days 15-19)
**Goal: Measurable spec quality and risk-based code classification.**

- **SNF Checker** (`@amble/core`)
  - 1SNF (Atomic Steps): Detect compound steps describing multiple actions
  - 2SNF (No Partial Dependencies): Detect steps irrelevant to scenario's behavior
  - 3SNF (No Transitive Dependencies): Detect implicit transitive chains
  - BCSF (Single Authority): Detect domain knowledge defined in multiple places
  - Quality score per feature, per scenario, overall project
  - Actionable suggestions: "Step X violates 1SNF — it describes 3 actions. Split into..."
  - `amble spec validate` — runs full SNF analysis with report

- **Governance Classifier**
  - `amble classify` or annotation-based: tag code/specs as Critical/Important/Standard/Routine
  - Rules engine: auth/payments/encryption → auto-classify Critical
  - Classification drives which verification tier applies
  - Config-overridable in `.amble/config.yaml`

- **Tier 1 Verification**
  - `amble verify` — automated gate wrapping existing tools
  - Plugin interface: register ESLint, TypeScript compiler, test runner, Semgrep
  - Parallel execution, unified report
  - Pass/fail gate with detailed findings

### Phase 4: AI Agent Integration + Adversarial Review (Days 20-26)
**Goal: Make AMBLE invisible infrastructure for AI agents.**

- **MCP Server** (`@amble/mcp`)
  - Expose Spec Graph through Model Context Protocol
  - Tools: `get_specs_for_module`, `get_impact_analysis`, `get_constraints`, `get_agent_work_order`
  - Agent Work Orders (AWO): compiled Layer 3 package with spec + contracts + verification criteria + traceability
  - AI agents get precisely scoped specs without loading entire graph

- **Adversarial Review** (`@amble/core`)
  - `amble review <file>` — AI reviews code against its linked spec
  - Standard/Routine code: single general adversarial pass
  - Important code: checklist-guided review (graph-generated domain-specific checklist)
  - Critical code: sequential deepening (Pass 1: compliance, Pass 2: "find what Pass 1 missed")
  - Report format: findings with severity, spec reference, suggested fix

- **Observability Contracts**
  - `amble observe generate` — reads Performance/Security Constraint Nodes from Spec Graph
  - Generates `observability.amble.yaml`: metric, threshold, violation definition, traces_to spec node, severity
  - Tool-agnostic format — teams choose how to consume (scripts, Grafana adapter, Datadog adapter)

### Phase 5: Intelligence + Ecosystem (Days 27-35)
**Goal: AMBLE becomes a learning system.**

- **Specification Intelligence Engine (SIE)**
  - `amble incident capture <description>` — log production incidents linked to spec nodes
  - Pattern categorization: "payment modules miss concurrency edge cases" → auto-add to checklist
  - Feed learned patterns back into spec generation prompts
  - Feed learned patterns into adversarial review checklists
  - Dashboard: most common spec gaps by domain, improvement trend over time

- **Continuous Overhead Audit (COA)**
  - `amble coa audit` — runs the five-question audit against current framework config
  - Automated tracking: which verification layers catch issues, which don't
  - Flag drop candidates: layers with zero findings over configurable period
  - Report: "Tier 2 review for Standard code has caught 0 issues in last 50 runs → drop candidate"

- **Domain Templates**
  - Installable via `amble template install web-app`
  - Pre-built spec category checklists: auth, authorization, error handling, rate limiting, logging, data deletion, etc.
  - System flags: "You have an API but no rate limiting specification"
  - Community-contributed, published to NPM as `@amble/template-*`

- **Metrics Dashboard**
  - `amble metrics` — measure the 27 validation attributes
  - Code Quality (8): defect density, hollow code rate, security vulns, duplication, complexity, type safety, edge case coverage, dead code
  - Process Efficiency (8): spec writing time, implementation time, rework rate, review efficiency, cycle time, iteration count, spec-to-code ratio, context switching
  - Reliability (7): integration defects, spec compliance, regression rate, API contract violations, state consistency, error handling, performance adherence
  - Traceability (4): traceability completeness, spec coverage, human oversight rate, verification pass rate

- **Progressive Trust Elevation (PTE)**
  - Agent trust levels: Low → Medium → High → Full
  - Start low: agent output always reviewed
  - Elevate based on verified track record per module/domain
  - Config-driven thresholds

---

## Paper Track: Execution Phases (Parallel, Independent)

### Paper Phase 1: Structure & Methodology (Weeks 1-2)
- Finalize paper structure per Section 17 of Research Doc v2
- Sections 1-6: Introduction, Literature Review, Framework, GS-BDD, Self-Regulating Framework, Methodology Synthesis
- These sections can be written NOW from existing research

### Paper Phase 2: Pilot Study Execution (Weeks 3-6)
- Build a real full-stack web app (auth, role-based access, payment logic)
- Build it TWICE: once with AMBLE methodology (manual, no tool needed), once without
- Same developer, same AI tools, same scope, same calendar time
- Collect all 27 metrics throughout both builds
- Blind evaluation where possible

### Paper Phase 3: Results & Analysis (Weeks 7-8)
- Write Sections 7-8: Pilot Study Design, Results
- Comparative analysis across all 27 metrics
- Honest assessment: where AMBLE helped, where it didn't

### Paper Phase 4: Discussion & Submission (Weeks 9-10)
- Write Sections 9-11: Discussion, Future Work, Conclusion
- Target venues: ICSE, FSE, ASE (top software engineering conferences)
- Alternative: IEEE Software, JSS (journals — longer review but broader reach)
- Pre-print on arXiv for immediate visibility

---

## Global Recognition Strategy

### The Adoption Flywheel

```
Spec Generator (try it) → Spec Graph (understand it) → MCP Server (depend on it) → Community (extend it)
     ↑                                                                                        ↓
     └────────────────── Word of mouth / "Built with AMBLE" ←─────────────────────────────────┘
```

### Launch Strategy

1. **GitHub Launch**
   - Killer README mirroring the developer guide's narrative power
   - 60-second demo GIF: intent → spec generation → graph visualization → adversarial review
   - Clear "Get Started in 2 Minutes" section
   - Tagged: `ai-coding`, `sdlc`, `bdd`, `specification`, `developer-tools`, `ai-agents`

2. **Content Launch (Week of GitHub launch)**
   - Hacker News post: "AMBLE — the first SDLC designed for AI coding agents"
   - Dev.to / Medium deep-dive: the hollow code problem and how AMBLE solves it
   - Twitter/X thread: the 3 scenarios from the developer guide (relatable pain → solution)
   - YouTube: 5-minute walkthrough demo

3. **Academic Launch (When paper accepted)**
   - Conference presentation with live tool demo
   - arXiv pre-print for immediate citation
   - Cross-reference: paper cites tool, tool README cites paper

4. **Community Building**
   - `@amble/template-*` — domain templates as community contributions
   - Observability adapters: Grafana, Datadog, Prometheus (community-built)
   - Verification plugins: language-specific linters, security scanners
   - "Built with AMBLE" showcase — featured projects using the methodology
   - Discord/GitHub Discussions for methodology debates and tool feedback

5. **Integration Partnerships**
   - Claude Code: AMBLE as recommended MCP server in docs/examples
   - Cursor / Windsurf: integration guides
   - GitHub: Action marketplace listing
   - VS Code: extension for spec browsing and graph visualization

### What Makes AMBLE Earn Recognition (Not Just Downloads)

- **Novel intellectual contributions** — GS-BDD, SACI, SNF are genuinely new ideas with academic rigor. They get cited.
- **Immediate practical value** — Spec generation solves a real pain point today, before developers buy into the full methodology.
- **The MCP server makes it invisible** — Developers benefit from AMBLE without knowing they're using AMBLE (their AI agent uses it).
- **Self-pruning is a meme-worthy idea** — "The first framework that deletes its own features" is inherently shareable.
- **Paper + Tool + Community** — The trifecta. Academic credibility + practical adoption + sustainability.

---

## Tech Stack Specifics

| Concern | Choice | Why |
|---------|--------|-----|
| Language | TypeScript (strict mode) | Largest contributor base, NPM distribution, AI-native |
| Monorepo | pnpm workspaces + Turborepo | Fast, proven, good DX |
| Gherkin Parser | `@cucumber/gherkin` (extended) | Don't reinvent — extend with AMBLE-specific extraction |
| Graph Engine | Custom in-core (adjacency list + typed nodes/edges) | No external dependency needed — graphs are JSON serializable |
| Graph Visualization | D3.js (force-directed) served via local HTTP | Interactive, browser-native, no install |
| CLI Framework | `commander` or `oclif` | Mature, plugin-friendly |
| MCP Server | `@modelcontextprotocol/sdk` | Official SDK, direct integration with Claude Code |
| LLM Integration | Adapter pattern: Anthropic SDK / OpenAI SDK / Ollama | Provider-agnostic, config-driven |
| Testing | Vitest + Playwright (for viz) | Fast, TypeScript-native |
| Storage | JSON files in git (`/specs/.amble/graph.json`) | Zero infrastructure, diffable, SaC |
| CI/CD | GitHub Actions | Standard, free for open source |
| Documentation | VitePress or Starlight | Modern doc sites, markdown-based |

---

## Verification: How to Test End-to-End

1. **Unit tests:** Each module in `@amble/core` tested independently (Vitest)
2. **Integration tests:** CLI commands exercised against sample projects
3. **Snapshot tests:** Spec Graph output for known Gherkin inputs
4. **E2E scenario:** `amble init` → `amble spec generate` → `amble spec validate` → `amble graph visualize` → `amble verify` on a sample project
5. **MCP integration test:** AI agent queries Spec Graph through MCP server, receives correct focused specs
6. **SACI tests:** Concurrent change simulation, consistency violation detection, atomic rollback
7. **SNF tests:** Known violation examples from Research Doc v2 (compound steps, partial dependencies, transitive chains, duplicate authority)
8. **Dogfood:** Use AMBLE to specify and verify AMBLE's own features as the project matures

---

## File Structure (Initial Monorepo)

```
amble/
├── packages/
│   ├── core/              # Spec Graph, SACI, SNF, SIE, COA, Governance
│   │   ├── src/
│   │   │   ├── graph/     # GS-BDD engine (nodes, edges, queries, impact)
│   │   │   ├── saci/      # Atomic changesets, consistency, isolation
│   │   │   ├── snf/       # Normal form checkers (1SNF→BCSF)
│   │   │   ├── spec/      # Three-layer spec model, compilation
│   │   │   ├── generate/  # AI-mediated spec generation
│   │   │   ├── verify/    # Verification pipeline, plugin interface
│   │   │   ├── review/    # Adversarial review engine
│   │   │   ├── govern/    # Risk classification, governance rules
│   │   │   ├── sie/       # Specification Intelligence Engine
│   │   │   ├── coa/       # Continuous Overhead Audit
│   │   │   ├── observe/   # Observability contract generator
│   │   │   └── storage/   # Git-native JSON storage
│   │   ├── tests/
│   │   └── package.json
│   ├── parser/            # Gherkin → Spec Graph parser
│   │   ├── src/
│   │   └── package.json
│   ├── cli/               # CLI commands
│   │   ├── src/
│   │   │   ├── commands/  # init, spec, graph, verify, review, observe, coa, metrics
│   │   │   └── index.ts
│   │   └── package.json
│   ├── mcp/               # MCP server for AI agents
│   │   ├── src/
│   │   └── package.json
│   └── github-action/     # GitHub Action wrapper
│       └── package.json
├── templates/             # Domain templates (web-app, api, payment, auth)
├── docs/                  # VitePress documentation site
├── examples/              # Example projects using AMBLE
├── turbo.json
├── pnpm-workspace.yaml
├── package.json
└── README.md
```
