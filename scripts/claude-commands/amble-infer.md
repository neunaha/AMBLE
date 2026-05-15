---
name: amble-infer
description: AI-generate Gherkin specs from source code via claude -p subprocess
---

# /amble-infer

Run `amble spec infer .` against the current project (or the path the user provided as `$ARGUMENTS` if non-empty).

## Behaviour

- This makes real LLM calls through your local `claude` binary. Cost lands on the local Claude Code account (not AMBLE's, not Anthropic-direct).
- For a quick no-cost run, suggest the user use `/amble-infer` with `--offline` appended, which produces deterministic templates without LLM calls.

## Report

After it finishes:
- Number of features generated
- File paths (`specs/<feature>/<feature>.feature`)
- One-line preview per feature: title + scenario count

## Failure modes

- `claude` binary not on PATH → tell the user to install Claude Code first
- No matching source files → tell the user the `--ext` flag accepts a comma-separated list
- Project not initialized → suggest `/amble-init` first
