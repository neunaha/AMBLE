---
name: amble-infer
description: AI-generate Gherkin specs from source code via claude -p subprocess
---

# /amble-infer

Run `amble spec infer .` against the current project (or the path the user provided as `$ARGUMENTS` if non-empty).

## Behaviour

- Calls run through the user's local `claude` binary as subprocesses (ADR-023). Auth and billing belong to Claude Code (Pro/Max flat-rate, or API-backed if the user configured `ANTHROPIC_API_KEY` / Bedrock / Vertex). AMBLE has no API path of its own.
- For a deterministic no-LLM run (offline, CI, or just to validate the pipeline), suggest `/amble-infer --offline` — produces templated `.feature` files without any `claude -p` calls.

## Report

After it finishes:
- Number of features generated
- File paths (`specs/<feature>/<feature>.feature`)
- One-line preview per feature: title + scenario count

## Failure modes

- `claude` binary not on PATH → tell the user to install Claude Code first
- No matching source files → tell the user the `--ext` flag accepts a comma-separated list
- Project not initialized → suggest `/amble-init` first
