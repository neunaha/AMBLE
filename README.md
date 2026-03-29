# AMBLE

Agent-Model-Based Lifecycle Engineering — a specification-first SDLC for AI-assisted development.

## Prerequisites

- **Node.js** >= 22 ([download](https://nodejs.org/))
- **pnpm** >= 9.15 (`npm install -g pnpm` or use `corepack enable && corepack prepare pnpm@9.15.4 --activate`)

## Getting Started

```bash
# 1. Clone the repo
git clone https://github.com/divyansh2508/AMBLE.git
cd AMBLE

# 2. Install dependencies
pnpm install

# 3. Build all packages
pnpm run build

# 4. Run tests
pnpm run test

# 5. Typecheck
pnpm run typecheck
```

## Project Structure

```
AMBLE/
├── packages/
│   ├── amble/       # Core engine + Gherkin parser + CLI
│   └── mcp/         # MCP server for AI agent integration
├── turbo.json       # Turborepo build pipeline
├── tsconfig.base.json  # Shared TypeScript config (strict)
└── pnpm-workspace.yaml
```

## Troubleshooting

**pnpm not found:** If you can't install pnpm globally due to permissions, use `npx pnpm install` and `npx pnpm run build` instead.

**Node version:** This project requires Node 22+. Check with `node --version`.
