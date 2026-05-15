---
name: amble
description: Bootstrap AMBLE in this project — init + spec infer + graph rebuild
---

# /amble — Bootstrap AMBLE

Run the three-step adoption flow against the current project. Use the Bash tool for each step. Stop early and report if any step fails.

## Steps

### 1. `amble init`
Creates `specs/` and `specs/.amble/config.yaml`. If the directory already exists, AMBLE skips creation and prints "already initialized" — that's fine, continue.

### 2. `amble spec infer .`
Scans source files (`.ts`/`.js`/`.py`/etc.), groups by directory, generates Gherkin `.feature` files via `claude -p`. This makes real LLM calls and counts against the local Claude Code account. Cost is typically `$0.05 – $0.50` for a small/medium project.

If the user has not authorized the LLM cost, run `amble spec infer . --offline` instead to produce deterministic templates without LLM calls.

### 3. `amble graph rebuild`
Builds the typed Spec Graph from the generated `.feature` files. Reports node/edge/feature counts.

## After all three succeed

In one short paragraph, surface:
- How many features were generated and where (`specs/<feature>/`)
- Graph stats (nodes / edges / features)
- A suggestion: `amble classify --all` and `amble spec validate --all` to see risk tiers and quality grades next

## If a step fails

- Show the exact error output
- Do NOT continue to the next step
- Do NOT try to "fix" the project by editing files — let the user inspect first
- Suggest the likely cause (missing `claude` binary, no source files at this path, etc.)
