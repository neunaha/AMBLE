# AMBLE

Agent-Model-Based Lifecycle Engineering — a specification-first SDLC for AI-assisted development.

## What AMBLE Does

AMBLE turns plain English into structured, validated Gherkin specifications that any AI coding agent can use to produce better code.

```
You describe: "Users can log in with email and password, get locked out after 5 failed attempts"
AMBLE generates: Feature files, contracts, graph fragments — structured specs, not vague prompts
```

## Features

- **Project Management** — Create and switch between AMBLE projects by name
- **AI-Mediated Spec Generation** — Describe features in plain English, get structured Gherkin
- **Batch Generation from File** — Feed a requirements doc, AMBLE extracts and generates all features
- **Offline Mode** — Generate templates without an API key
- **Multi-Provider Support** — Anthropic (Claude), OpenAI (GPT), Ollama (local)
- **Cost Guardrails** — Budget limits, spend tracking, dry-run mode

## Prerequisites

- **Node.js** >= 22 ([download](https://nodejs.org/))
- **pnpm** >= 9.15 (`npm install -g pnpm` or use `corepack enable && corepack prepare pnpm@9.15.4 --activate`)

## Getting Started

```bash
# 1. Clone and build
git clone https://github.com/divyansh2508/AMBLE.git
cd AMBLE
git checkout feat/phase-1-spec-generation
pnpm install && pnpm run build

# 2. Initialize a project (asks for name, provider, API key)
./amble.sh init

# 3. Generate specs interactively
./amble.sh spec generate

# 4. Or generate from a requirements file
./amble.sh spec generate --file requirements.md

# 5. View your specs
./amble.sh spec list
./amble.sh spec show <feature-name>
```

## CLI Commands

### `amble init`
Set up a new project or open an existing one.

```
$ ./amble.sh init

  AMBLE — Agent-Model-Based Lifecycle Engineering

? What would you like to do?
  ❯ Create a new project
    my-web-app
    uat-project

? Project name: my-web-app
? What problem does your project solve? E-commerce platform
? Who are the primary users? Shoppers, admins
? What are the core capabilities? Catalog, checkout, payments
? LLM provider: Anthropic (Claude)
? Enter your API key: ****

  ✓ API key saved. Everything is set up.
```

### `amble spec generate`
Generate specs from plain English (interactive or with flags).

```bash
# Interactive (just talks to you)
./amble.sh spec generate

# With flags (non-interactive, for scripts/CI)
./amble.sh spec generate --intent "Users can reset password via email" --name password-reset

# From a requirements document (batch)
./amble.sh spec generate --file docs/requirements.md

# Offline (no API key needed)
./amble.sh spec generate --intent "User login" --name auth-login --offline
```

### `amble spec list`
List all generated features.

### `amble spec show <feature>`
Display a feature's Gherkin specification.

## Project Structure

```
AMBLE/
├── packages/
│   ├── amble/       # Core engine + Gherkin parser + CLI
│   │   ├── src/
│   │   │   ├── cli/        # CLI commands (init, spec)
│   │   │   ├── core/       # Engine (config, generate, llm, registry, interfaces)
│   │   │   ├── parser/     # Gherkin parser + entity extractor
│   │   │   └── storage/    # File writer + fragment creator
│   │   └── tests/          # 148 tests
│   └── mcp/         # MCP server for AI agent integration (Phase 4)
├── uat/             # UAT runner with auto-evaluation
├── turbo.json       # Turborepo build pipeline
└── tsconfig.base.json  # Shared TypeScript config (strict)
```

## Testing

```bash
pnpm run test      # Run all 148 tests
pnpm run build     # Build all packages
pnpm run typecheck # Type check
pnpm run uat       # Interactive UAT runner
```

## Troubleshooting

**pnpm not found:** Use `npx pnpm install` and `npx pnpm run build` instead.

**Node version:** Requires Node 22+. Check with `node --version`.

**API key issues:** Run `amble init` again — it will prompt you to enter your key.
