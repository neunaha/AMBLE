---
description: "AMBLE project-specific forbidden patterns and blocking rules"
alwaysApply: true
---

# Forbidden Patterns

## Never Do
- `rm -rf /` or `rm -rf ~` or `rm -rf .` — catastrophic data loss
- `git push --force` to main — destroys shared history
- `git reset --hard` without explicit user confirmation
- Edit `.amble/config.yaml` in user projects without asking — contains API keys
- Commit `.env`, `config.yaml` with secrets, `usage.json` with spend data
- Use `any` type in TypeScript — use `unknown` and narrow
- Write to `graph.json` as a single file — ALWAYS use fragmented storage
- Skip schema_version field in any graph storage file
- Make LLM API calls without `--dry-run` / `--offline` fallback path
- Write cross-feature edges to `cross-refs.json` directly — it is a computed index, rebuilt from fragments
- Deploy/publish to NPM without explicit user confirmation

## Always Do
- Run `pnpm test` before claiming work is complete
- Include `schema_version` in every JSON storage file
- Provide `--offline` fallback for every LLM-dependent command
- Validate Gherkin against @cucumber/gherkin parser before writing to graph
- Update `.claude/progress.md` when completing a phase
- Update `.claude/decisions.md` when making architectural choices
- All LLM calls go through `core/llm/gateway.ts`, which uses `claude -p` subprocess. Never call Anthropic/OpenAI/Ollama HTTP directly.
