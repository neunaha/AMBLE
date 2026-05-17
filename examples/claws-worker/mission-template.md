# AMBLE-Enriched Worker Mission Template

You are a Claws worker implementing: {{FEATURE_NAME}}

## Step 1 — Fetch context
Call: get_agent_work_order({ module: "{{FEATURE_NAME}}" })
Read the AWO carefully. Note the risk tier and every constraint — they are hard gates.

## Step 2 — Implement
Implement each Gherkin scenario in the AWO. For Tier 1 (Critical) features, write
tests before touching production code (TDD). For Tier 3+, tests can follow.

## Step 3 — Verify
Run every item in the AWO's verificationCriteria before proceeding:
- ESLint: npx eslint src/
- TypeScript: npx tsc --noEmit
- Tests: npm test
All three must be green. A failing verification is a blocking failure — do not skip.

## Step 4 — Complete
Follow the Claws five-layer completion convention:
- F1 (Bash): git status --short
- F2 (Bash): git log --oneline -5
- F3 (MCP): claws_done()   ← primary completion signal
- F4 (Bash): print the CLAWS done marker to stdout (see Claws docs for exact string)
- F5 (chat): end your final message with the CLAWS done marker
