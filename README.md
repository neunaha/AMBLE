# AMBLE

**Agent-Model-Based Lifecycle Engineering** — a specification-first SDLC for AI-assisted development.

AMBLE turns existing codebases into executable specification graphs, lets Claude Code work on them with full project context, and verifies every change against typed constraints. **No API key, no provider config** — AMBLE uses your local Claude Code installation.

---

## Quick install (one command)

```bash
curl -fsSL https://raw.githubusercontent.com/divyansh2508/AMBLE/main/scripts/install.sh | bash
```

That's it. The installer:

1. Verifies prerequisites (`claude`, `node 22+`, `git`)
2. Clones AMBLE to `~/.amble`
3. Installs dependencies and builds packages
4. Links the `amble` CLI globally so you can run it from anywhere
5. Registers AMBLE's MCP server with Claude Code (writes `~/.claude.json` with a timestamped backup)
6. Prints a verification report and your next commands

**Optional environment overrides:**

```bash
AMBLE_INSTALL_DIR=~/code/amble \
AMBLE_BRANCH=feat/something \
AMBLE_SKIP_MCP=1 \
  curl -fsSL https://raw.githubusercontent.com/divyansh2508/AMBLE/main/scripts/install.sh | bash
```

After install, restart any open Claude Code session — AMBLE's MCP tools will appear automatically.

---

## Step-by-step manual install

If you'd rather not pipe a script to bash, do the same steps by hand.

### 1. Install prerequisites

| Tool | Why | Check |
|---|---|---|
| **[Claude Code](https://docs.claude.com/claude-code)** | AMBLE's LLM backend — uses your local Claude auth | `claude --version` |
| **Node 22+** | Runtime | `node --version` |
| **Git** | Clone the repo | `git --version` |
| **pnpm 9.15+** | Workspace + build (auto-installed via corepack) | `pnpm --version` |

### 2. Clone the repo

```bash
git clone https://github.com/divyansh2508/AMBLE.git ~/.amble
cd ~/.amble
```

### 3. Install + build + link

```bash
pnpm setup
```

This runs `scripts/setup-local.sh`, which does the same install/build/link/MCP-register flow as the curl installer (skipping the clone step since you already have the repo).

Equivalent manual steps:

```bash
pnpm install
pnpm build
pnpm --filter amble link --global
```

### 4. Register the MCP server with Claude Code

`pnpm setup` does this for you. If you used the manual `pnpm install`/`build`/`link` route, add this to `~/.claude.json`:

```json
{
  "mcpServers": {
    "amble": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/.amble/packages/mcp/dist/cli.js"]
    }
  }
}
```

Replace `/absolute/path/to/.amble` with your install directory.

### 5. Verify

```bash
amble --version    # prints the version
claude --version   # Claude Code is reachable
```

Open Claude Code in any project. The AMBLE MCP tools (`get_specs_for_module`, `get_impact_analysis`, `get_constraints`, `get_agent_work_order`) should appear automatically.

---

## Your first AMBLE workflow

**From a terminal:**
```bash
cd ~/your-project          # any TypeScript / JavaScript / Python project
amble init                 # creates specs/ + minimal config
amble spec infer .         # AI scans your code, generates Gherkin specs
amble graph rebuild        # builds the typed spec graph
amble classify             # assigns risk tier per feature (Critical / Important / Standard / Routine)
amble spec validate        # SNF quality grade A-F + actionable suggestions
```

**From inside Claude Code** (after install, restart Claude Code once to pick up the commands):

| Slash command | Equivalent CLI |
|---|---|
| `/amble` | bootstrap: `init` + `spec infer .` + `graph rebuild` in one step |
| `/amble-init` | `amble init` |
| `/amble-infer` | `amble spec infer .` |
| `/amble-graph` | `amble graph rebuild` |

The installer copies these into `~/.claude/commands/` so they work in any project automatically.

After ~10 minutes you have specs for a codebase that had none. Then open the project in Claude Code:

```
You: "Add password reset to the auth module"

Claude Code (under the hood):
  → calls AMBLE MCP tool get_agent_work_order
  → receives: existing auth spec + constraints + risk tier (Critical) +
              verification criteria + traceability links
  → writes the new .feature file informed by spec context
  → writes implementation
  → runs `amble review src/auth/reset.ts` via Bash (Critical → 2-pass adversarial)
  → runs `amble verify` (eslint + tsc + tests + semgrep)
  → reports findings + green gates
```

---

## CLI command reference

| Capability | Command |
|---|---|
| Initialize AMBLE in a project | `amble init` |
| AI-bootstrap specs from existing code | `amble spec infer .` |
| Generate specs from a requirements doc | `amble spec generate --file requirements.md` |
| Generate specs interactively | `amble spec generate` |
| List all features | `amble spec list` |
| Show one feature's Gherkin | `amble spec show <feature-name>` |
| SNF quality grade (A-F) | `amble spec validate` |
| Detect spec/test drift | `amble spec sync` |
| Build the typed spec graph | `amble graph rebuild` |
| "What breaks if I change this?" | `amble graph impact <node-id>` |
| "Which specs cover this module?" | `amble graph query --module <name>` |
| Risk-tier features | `amble classify` |
| Run verification gates | `amble verify` |
| Adversarial AI review of a file | `amble review src/path/to/file.ts` |
| Live SLO health dashboard | `amble observe` |
| Generate observability YAML | `amble observe generate` |

Every LLM-touching command supports `--offline` (templates, no LLM call) and `--dry-run` (logs the intent, makes no call).

---

## How AMBLE integrates with Claude Code

AMBLE does not make HTTP calls to Anthropic/OpenAI/Ollama. Instead, it invokes your local `claude` binary as a subprocess (`claude -p --output-format json`). This means:

- ✅ **No API key in AMBLE.** Auth lives in Claude Code (Pro/Max subscription, `ANTHROPIC_API_KEY`, Bedrock, or Vertex — whatever you have configured).
- ✅ **One billing surface.** LLM costs land on your Claude Code account.
- ✅ **Zero AMBLE config.** No `.amble/config.yaml` provider setup, no `model` field, no budget thresholds you have to set up.
- ✅ **MCP integration.** Claude Code reads AMBLE's spec graph through 4 MCP tools — full project context delivered to the agent before each prompt.

The architectural decision is documented in [`.claude/decisions.md`](.claude/decisions.md) (ADR-023).

---

## Terminal Orchestration (Claws Integration)

AMBLE works natively with [Claws](https://github.com/neunaha/claws), a VS Code terminal orchestration layer for AI-driven development.

When Claws dispatches a worker agent to implement a feature, the worker can call AMBLE's MCP tools at the start of its session to receive a full Agent Work Order:

```
get_agent_work_order({ module: "checkout-flow" })
```

This returns the feature's Gherkin scenarios, business constraints, risk tier, and verification criteria — giving the worker structured context before it writes a line of code.

After implementation, the worker runs the verification criteria from the AWO as its own F1/F2 gate before signaling completion.

**Setup**: Register both MCP servers in your project's `.mcp.json`:
```json
{
  "servers": {
    "claws": { "command": "node", "args": [".claws-bin/mcp_server.js"] },
    "amble": { "command": "npx", "args": ["amble-mcp", "--project", "."] }
  }
}
```

With both registered, Claws workers have terminal control AND spec-graph context in a single Claude Code session.

---

## Project structure

```
AMBLE/
├── packages/
│   ├── amble/             # Core engine + Gherkin parser + CLI
│   │   └── src/
│   │       ├── cli/         # init, spec, graph, classify, verify, review, observe
│   │       ├── core/
│   │       │   ├── generate/   # AI-mediated spec generation (uses LLM gateway)
│   │       │   ├── graph/      # GS-BDD SpecGraph (6 node types, 9 edge types)
│   │       │   ├── govern/     # Risk-tier classifier
│   │       │   ├── infer/      # Reverse flow: source code → Gherkin
│   │       │   ├── llm/        # Single backend: claude -p subprocess
│   │       │   ├── observe/    # Audit logger + SLO metrics
│   │       │   ├── review/     # Adversarial review engine
│   │       │   ├── saci/       # Atomic writes + consistency checker
│   │       │   ├── snf/        # SNF quality checker (1SNF-BCSF)
│   │       │   ├── drift/      # Spec/test drift detection
│   │       │   └── verify/     # Verification pipeline (eslint + tsc + tests + semgrep)
│   │       ├── parser/         # Extended Gherkin parser
│   │       └── storage/        # Fragmented JSON storage (crash-safe)
│   └── mcp/               # MCP server — 4 tools for AI agents
├── scripts/               # install.sh, setup-local.sh
├── uat/                   # UAT runner with auto-evaluation
└── early-documentation/   # Research papers, methodology, execution plan
```

---

## Architecture notes

- **Specs are standard Gherkin.** If AMBLE disappears, `.feature` files work with Cucumber/Behave/SpecFlow — no lock-in.
- **Fragmented storage.** Per-feature JSON fragments live alongside their `.feature` files. `cross-refs.json` is a *computed* index, rebuildable any time via `amble graph rebuild`.
- **Single LLM backend.** All LLM calls go through `core/llm/gateway.ts`, which spawns `claude -p`. No direct HTTP provider code anywhere in the tree.
- **Offline fallback.** Every LLM-dependent command has `--offline` (deterministic templates) and `--dry-run` (logs intent, makes no call).
- **Audit trail.** `amble observe` shows every LLM call, exit code, latency, and cost — derived from the JSON Claude returns.
- **Schema versioned.** Every storage file includes `schema_version`. Migration runner triggers on version mismatch.

---

## Testing

```bash
pnpm test           # full test suite across amble + mcp
pnpm typecheck      # 0 TS errors (strict mode)
pnpm build          # build all packages
pnpm lint           # eslint across packages
```

---

## Troubleshooting

**`claude --version` fails.**
Install Claude Code first: <https://docs.claude.com/claude-code>. AMBLE has no built-in LLM auth — it inherits Claude Code's.

**`amble --version` fails after install.**
The global link didn't register. From the AMBLE repo, run `pnpm --filter amble link --global`. Check `which amble`. If your shell predates the link, restart it (`exec $SHELL`).

**MCP tools don't appear in Claude Code.**
Restart Claude Code. Verify `~/.claude.json` contains an `amble` entry under `mcpServers` with an absolute `args` path that exists. The installer writes a timestamped backup (`~/.claude.json.bak.YYYYMMDD-HHMMSS`) — diff against it if something looks wrong.

**Build fails.**
Confirm Node 22+, pnpm 9.15+. From a clean clone: `pnpm install --frozen-lockfile && pnpm build`. If a package fails to resolve, check `pnpm-workspace.yaml`.

**Spec generation / review hangs.**
The `claude -p` subprocess is making a real LLM call — first-time latency can be 5–15s. If it sits longer, kill it and rerun with `AMBLE_DEBUG=1` to see what's being sent.

**Want more detail.**
Set `AMBLE_DEBUG=1` to trace every business-logic decision:

```bash
AMBLE_DEBUG=1 amble review src/auth.ts 2>&1 | grep '\[DBG\]'
AMBLE_DEBUG=1 amble graph rebuild 2>&1 | grep '\[DBG\]'
```

---

## Uninstall

```bash
# Remove the global CLI link
pnpm --filter amble unlink --global

# Remove the MCP entry from ~/.claude.json (manual edit, or use jq)
jq 'del(.mcpServers.amble)' ~/.claude.json > ~/.claude.json.tmp && mv ~/.claude.json.tmp ~/.claude.json

# Remove the install directory
rm -rf ~/.amble
```

---

## Contributing

See `CLAUDE.md` for project conventions and `.claude/decisions.md` for the architectural decision log (ADR-001 onwards). Open issues at <https://github.com/divyansh2508/AMBLE/issues>.

---

## License

See `LICENSE` (forthcoming).
