# AMBLE

Agent-Model-Based Lifecycle Engineering — a specification-first SDLC for AI-assisted development.

## What AMBLE Does

AMBLE turns plain English into structured, validated Gherkin specifications that AI coding agents can use to produce better code. It then keeps those specs honest — through a typed graph engine, quality scoring, adversarial review, and a live observability dashboard.

```
You describe: "Users can log in with email and password, get locked out after 5 failed attempts"
AMBLE generates: Feature files, constraint contracts, graph fragments — structured specs, not vague prompts
AMBLE validates: SNF quality score, risk tier, impact graph, adversarial review
AMBLE monitors:  SLO health dashboard, observability contract YAML for your infra tooling
```

## Features

| Phase | Capability |
|-------|-----------|
| **Spec Generation** | AI-mediated Gherkin from plain English, batch mode, offline fallback, multi-provider (Claude / GPT / Ollama) |
| **Graph Engine** | Typed spec graph (6 node types, 9 edge types), BFS impact traversal, cross-feature linking |
| **SACI** | Crash-safe atomic writes, consistency checking, change sets |
| **Quality Scoring** | SNF checker (1SNF/2SNF/3SNF/BCSF), 0-100 quality score, improvement suggestions |
| **Governance** | Risk tier classifier (Critical/Important/Standard/Routine) |
| **Verification** | Parallel ESLint + tsc + vitest + Semgrep pipeline, tier-aware pass/fail gate |
| **Adversarial Review** | AI-driven code review with spec linkage; 2-pass deep review for Critical tier |
| **MCP Server** | 4 tools for AI agents — specs, impact, constraints, Agent Work Order |
| **Observability** | 6-metric SLO health dashboard, `observability.amble.yaml` contract generation |

## Prerequisites

- **Node.js** >= 22 ([download](https://nodejs.org/))
- **pnpm** >= 9.15 (`npm install -g pnpm` or `corepack enable && corepack prepare pnpm@9.15.4 --activate`)

## Getting Started

```bash
# 1. Clone and build
git clone https://github.com/divyansh2508/AMBLE.git
cd AMBLE
pnpm install && pnpm run build

# 2. Initialize a project
node packages/amble/dist/cli/index.js init

# 3. Generate specs interactively
node packages/amble/dist/cli/index.js spec generate

# Or generate from a requirements file
node packages/amble/dist/cli/index.js spec generate --file requirements.md
```

## CLI Reference

### Spec Generation

```bash
amble init                                    # Create or open a project
amble spec generate                           # Interactive spec generation
amble spec generate --intent "..." --name x  # Non-interactive / CI
amble spec generate --file requirements.md   # Batch from doc
amble spec generate --offline                # Template without API key
amble spec list                              # List all features
amble spec show <feature>                    # Show Gherkin for a feature
amble spec validate                          # SNF quality check (0-100 score)
```

### Graph Engine

```bash
amble graph rebuild                          # Build spec graph from .feature files
amble graph impact <nodeId>                  # BFS impact analysis from a node
amble graph query <module>                   # Query nodes by module/feature name
```

### Governance & Quality

```bash
amble classify                               # Classify specs by risk tier (Critical/Important/Standard/Routine)
amble spec validate                          # 1SNF/2SNF/3SNF/BCSF quality report
```

### Verification

```bash
amble verify                                 # Auto-detect preset (tsc+eslint+vitest)
amble verify --preset typescript             # TypeScript + ESLint + tests
amble verify --preset javascript             # ESLint + tests
amble verify --preset minimal                # tsc --noEmit only
amble verify --dry-run                       # Show what would run without running it
amble verify --json                          # JSON output for CI
```

### Adversarial Review

```bash
amble review src/auth.ts                     # AI review linked to specs
amble review src/auth.ts --offline           # Structural check only (no API)
amble review src/auth.ts --dry-run           # Show what would be reviewed
```

Critical-tier features receive a 2-pass review:
- Pass 1: spec compliance — does the code implement what's specified?
- Pass 2: adversarial — what did Pass 1 miss?

### Observability

```bash
amble observe                                # Live SLO health dashboard (6 metrics)
amble observe generate                       # Write observability.amble.yaml
```

The generated YAML is tool-agnostic (Prometheus / Datadog / custom), derived directly from your performance and security constraints.

### MCP Server (AI Agent Integration)

```bash
# Start the MCP server (stdio transport)
node packages/mcp/dist/cli.js --project <name>
```

Tools exposed to AI agents:

| Tool | What it does |
|------|-------------|
| `get_specs_for_module` | Return all scenarios for a module/feature |
| `get_impact_analysis` | BFS impact from a spec node |
| `get_constraints` | All constraints for a module (perf, security, business) |
| `get_agent_work_order` | Full AWO: spec + constraints + verification criteria + traceability |

Add to Claude Code's MCP config (`~/.claude/settings.json`):

```json
{
  "mcpServers": {
    "amble": {
      "type": "stdio",
      "command": "node",
      "args": ["packages/mcp/dist/cli.js", "--project", "my-project"]
    }
  }
}
```

## Runtime Debugging

Every business logic decision emits a structured log. Enable with `AMBLE_DEBUG=1`:

```bash
AMBLE_DEBUG=1 amble review src/auth.ts --offline 2>&1 | grep "\[DBG\]"
# [20:15:03] [DBG] [core/review/engine] Starting review {"file":"auth.ts","tier":"Standard","linked":true}
# [20:15:03] [DBG] [core/review/linker] Spec link {"slug":"auth","module":"Authentication","scenarios":12}
# [20:15:03] [DBG] [core/review/engine] Review complete {"file":"auth.ts","issueCount":2,"passed":false}

AMBLE_DEBUG=1 amble graph rebuild 2>&1 | grep "\[DBG\]"
# [20:15:10] [DBG] [core/graph/spec-graph] Graph built {"nodes":1240,"edges":1243,"features":19}
```

## Project Structure

```
AMBLE/
├── packages/
│   ├── amble/           # Core engine + Gherkin parser + CLI (451 tests)
│   │   └── src/
│   │       ├── cli/           # Commands (init, spec, graph, classify, verify, review, observe)
│   │       ├── core/
│   │       │   ├── generate/  # AI-mediated spec generation
│   │       │   ├── graph/     # GS-BDD SpecGraph (6 node types, 9 edge types)
│   │       │   ├── govern/    # Risk tier classifier
│   │       │   ├── llm/       # Centralized LLM gateway (Anthropic/OpenAI/Ollama)
│   │       │   ├── observe/   # Audit logger + SLO metrics
│   │       │   ├── review/    # Adversarial review engine
│   │       │   ├── saci/      # Atomic writes + consistency checker
│   │       │   ├── snf/       # SNF quality checker (1SNF–BCSF)
│   │       │   └── verify/    # Verification pipeline (ESLint/tsc/vitest/Semgrep)
│   │       ├── parser/        # Extended Gherkin parser
│   │       └── storage/       # Fragmented JSON storage (crash-safe)
│   └── mcp/             # MCP server — 4 tools for AI agents (18 tests)
├── uat/                 # UAT runner with auto-evaluation
├── turbo.json
└── tsconfig.base.json   # strict mode shared config
```

## Testing

```bash
pnpm run test      # 469 tests (451 amble + 18 mcp)
pnpm run build     # Build all packages
pnpm run typecheck # 0 TS errors
```

## Architecture Notes

- **Specs are standard Gherkin** — If AMBLE disappears, `.feature` files work with Cucumber/Behave/SpecFlow
- **Fragmented storage** — Per-feature JSON fragments; `cross-refs.json` is a computed index, rebuildable via `amble graph rebuild`
- **All LLM calls go through `core/llm/`** — No module imports provider SDKs directly; swap providers in config
- **Every AI command has offline fallback** — `--offline`, `--dry-run`, `--budget` flags throughout
- **Hollow code protection** — `AMBLE_DEBUG=1` traces every business logic decision at runtime

## Troubleshooting

**pnpm not found:** Use `npx pnpm install` and `npx pnpm run build` instead.

**Node version:** Requires Node 22+. Check with `node --version`.

**API key issues:** Run `amble init` again — it will prompt you to enter your key.

**Debug mode:** `AMBLE_DEBUG=1 amble <command> 2>&1` to see full execution trace.
