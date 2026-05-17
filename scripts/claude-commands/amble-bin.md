---
name: amble-bin
description: View or change the `claude` binary that AMBLE's LLM gateway invokes for `claude -p` subprocess calls. Multi-account / alias support.
---

# /amble-bin [<binary-name> | reset]

Sets or reports the binary AMBLE's LLM gateway (`packages/amble/src/core/llm/gateway.ts`) uses when spawning `claude -p` for spec generation, inference, review, and ingestion. Useful for users with multiple Claude accounts via shell aliases (e.g., `claude-neu`, `claude-work`, `claude-personal`).

This is independent of `/claws-bin`, which controls Claws worker terminals. The two binaries can differ — AMBLE's gateway might use one account, Claws workers another.

## Usage

- `/amble-bin claude-neu` → sets AMBLE's gateway binary to `claude-neu`. Persists in `specs/.amble/claude-bin` (gitignored — each developer chooses their own).
- `/amble-bin reset` → clears the file, reverts to default (`claude`) or the `AMBLE_CLAUDE_BIN` env var if set.
- `/amble-bin` (no arg) → reports the current binary and its source (file / env var / default).

## State file

- **Path:** `specs/.amble/claude-bin`
- **Format:** single line containing the binary name (e.g., `claude-neu`)
- **Gitignored:** yes — this is a per-developer preference, not a team-level decision
- **Resolution order** (gateway picks the first that exists):
  1. `specs/.amble/claude-bin` (per-project override)
  2. `AMBLE_CLAUDE_BIN` environment variable
  3. Default: `claude`

## How to act

1. **Read current state.** Inspect in order:
   - `cat specs/.amble/claude-bin 2>/dev/null` (trim whitespace; if non-empty, that is the active binary, source = `file`)
   - else `printenv AMBLE_CLAUDE_BIN` (if set, source = `env`)
   - else default to `claude` (source = `default`)

2. **If no argument was passed**: print
   ```
   AMBLE gateway binary: <name>  (source: <file|env|default>)
   ```
   and stop.

3. **If argument is `reset`**:
   - If `specs/.amble/claude-bin` exists, delete it (`rm specs/.amble/claude-bin`).
   - Print: `AMBLE gateway binary reset to default. Active: <resolved binary> (source: <env|default>).`

4. **If argument is a binary name** (any other non-empty string):
   - Verify the binary exists on PATH: `command -v <name>`. If not found, refuse and print:
     ```
     Binary `<name>` not found on PATH. Install it or use a shell alias before setting.
     Current binary unchanged: <previous name>
     ```
     Stop without writing.
   - If found, ensure `specs/.amble/` exists. If it does not, refuse and print: `AMBLE not initialized here — run 'amble init' first.` Stop.
   - Write `<name>\n` to `specs/.amble/claude-bin`.
   - Print:
     ```
     AMBLE gateway binary set to: <name>
     Active immediately — next 'amble spec generate' / 'spec infer' / 'review' uses it.
     Persisted in specs/.amble/claude-bin (gitignored).
     ```

5. **Gitignore housekeeping.** If `specs/.amble/claude-bin` is being written for the first time and `.gitignore` does not already exclude it (check with `grep -q 'specs/\.amble/claude-bin\|\.amble/claude-bin' .gitignore 2>/dev/null`), append the line to `.gitignore` and inform the user:
   ```
   Added 'specs/.amble/claude-bin' to .gitignore (per-developer setting).
   ```

## Notes

- This command does **not** restart any process — the gateway reads the file on each invocation, so the change is picked up by the next `amble` command.
- It does **not** validate that the chosen binary is actually a `claude` CLI (could be any executable). If a wrong binary is set, `amble spec generate` will fail at gateway-call time with a clear error from the subprocess.
- Single MCP-style call pattern: read → optionally verify → write → confirm. No deliberation, no pre-execution checks beyond `command -v`.
- Companion command: `/claws-bin` controls a different binary (Claws worker spawns). The two are independent.
