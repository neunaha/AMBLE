#!/usr/bin/env bash
# AMBLE local setup — for users who already have the repo cloned
#
# Usage:
#   pnpm setup                 (from repo root, after install)
#   bash scripts/setup-local.sh
#
# Environment overrides:
#   AMBLE_SKIP_MCP   set to 1 to skip Claude Code MCP registration

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKIP_MCP="${AMBLE_SKIP_MCP:-}"
cd "$REPO_ROOT"

echo "→ AMBLE local install from $REPO_ROOT"

# ─── 1. Prerequisites ──────────────────────────────────────────────────────
if ! command -v claude >/dev/null; then
  echo ""
  echo "✗ claude CLI not found."
  echo "  AMBLE requires Claude Code: https://docs.claude.com/claude-code"
  exit 1
fi

# Ensure pnpm is on PATH. If absent but corepack is available, create a
# transient shim that wraps `corepack pnpm` — this lets turbo's per-package
# subprocess find a pnpm binary without requiring `corepack enable` (which
# needs root to write to /usr/local/bin).
if ! command -v pnpm >/dev/null; then
  if command -v corepack >/dev/null; then
    echo "→ pnpm not on PATH — creating transient corepack shim (no root needed)"
    SHIM_DIR="$(mktemp -d -t amble-pnpm.XXXXXX)"
    cat > "$SHIM_DIR/pnpm" <<'SHIM_EOF'
#!/usr/bin/env bash
exec corepack pnpm "$@"
SHIM_EOF
    chmod +x "$SHIM_DIR/pnpm"
    export PATH="$SHIM_DIR:$PATH"
    trap 'rm -rf "$SHIM_DIR"' EXIT
  else
    echo "✗ pnpm and corepack both unavailable."
    echo "  Install pnpm: npm install -g pnpm@9.15.4"
    exit 1
  fi
fi

# ─── 2. Install + build ────────────────────────────────────────────────────
echo "→ Installing dependencies..."
pnpm install --silent

echo "→ Building packages..."
pnpm build

# ─── 3. Install amble CLI shim ─────────────────────────────────────────────
# Install a small bash shim at $HOME/.local/bin/amble that execs the built
# CLI via node. This avoids `pnpm link --global` (which needs PNPM_HOME
# configured) and `npm install -g` (which needs root for /usr/local/bin).
# $HOME/.local/bin is the de-facto user-local bin directory on macOS/Linux.
echo "→ Installing amble CLI shim..."

BIN_DIR="$HOME/.local/bin"
mkdir -p "$BIN_DIR"

CLI_PATH="$REPO_ROOT/packages/amble/dist/cli/index.js"
if [ ! -f "$CLI_PATH" ]; then
  echo "✗ Built CLI not found at $CLI_PATH — build must have failed."
  exit 1
fi

cat > "$BIN_DIR/amble" <<SHIM_EOF
#!/usr/bin/env bash
exec node "$CLI_PATH" "\$@"
SHIM_EOF
chmod +x "$BIN_DIR/amble"

# Check whether $BIN_DIR is on PATH already (it usually is — claude lives here too).
case ":$PATH:" in
  *":$BIN_DIR:"*)
    ;;
  *)
    echo ""
    echo "⚠ $BIN_DIR is not on your PATH."
    echo "  Add this line to your shell profile (~/.zshrc or ~/.bashrc):"
    echo ""
    echo "    export PATH=\"\$HOME/.local/bin:\$PATH\""
    echo ""
    echo "  Then run: exec \$SHELL"
    ;;
esac

# ─── 4. MCP registration ───────────────────────────────────────────────────
# Two-pronged registration:
#   (a) <claude-config>/.claude.json — global fallback, works when Claude Code CWD == project root
#   (b) .mcp.json in $REPO_ROOT — per-project, explicit --project path, most reliable
#
# Honors CLAUDE_CONFIG_DIR so alternate profiles (e.g. ~/.claude-campus) work.
# Layout: when CLAUDE_CONFIG_DIR is set, .claude.json and commands/ both live
# INSIDE that dir. When unset, Claude Code uses ~/.claude.json (outside ~/.claude).
if [ -n "${CLAUDE_CONFIG_DIR:-}" ]; then
  CLAUDE_CFG_DIR="$CLAUDE_CONFIG_DIR"
  CFG="$CLAUDE_CFG_DIR/.claude.json"
else
  CLAUDE_CFG_DIR="$HOME/.claude"
  CFG="$HOME/.claude.json"
fi

BACKUP=""

if [ -n "$SKIP_MCP" ]; then
  echo "→ Skipping MCP registration (AMBLE_SKIP_MCP set)"
else
  echo "→ Registering AMBLE MCP server with Claude Code ($CFG)..."

  MCP_PATH="$REPO_ROOT/packages/mcp/dist/cli.js"

  if [ ! -f "$MCP_PATH" ]; then
    echo "✗ MCP dist not found at $MCP_PATH — build must have failed."
    exit 1
  fi

  # (a) Global registration in ~/.claude.json (--project omitted; server defaults to CWD)
  [ -f "$CFG" ] || echo '{}' > "$CFG"
  BACKUP="$CFG.bak.$(date +%Y%m%d-%H%M%S)"
  cp "$CFG" "$BACKUP"

  if command -v jq >/dev/null; then
    jq --arg p "$MCP_PATH" \
       '.mcpServers = (.mcpServers // {}) | .mcpServers.amble = {type:"stdio", command:"node", args:[$p]}' \
       "$CFG" > "$CFG.tmp" && mv "$CFG.tmp" "$CFG"
  elif command -v python3 >/dev/null; then
    python3 - <<PYEOF
import json
cfg_path = "$CFG"
mcp_path = "$MCP_PATH"
with open(cfg_path) as f:
    cfg = json.load(f)
cfg.setdefault("mcpServers", {})["amble"] = {
    "type": "stdio",
    "command": "node",
    "args": [mcp_path],
}
with open(cfg_path, "w") as f:
    json.dump(cfg, f, indent=2)
PYEOF
  else
    echo "⚠ Neither jq nor python3 found. Edit $CFG manually and add:"
    echo "    \"mcpServers\": { \"amble\": { \"type\":\"stdio\", \"command\":\"node\", \"args\":[\"$MCP_PATH\"] } }"
  fi

  # (b) Per-project registration in $REPO_ROOT/.mcp.json (explicit --project path)
  # This is the most reliable form: Claude Code reads .mcp.json from the workspace root
  # and the server knows exactly which project to serve, regardless of CWD.
  LOCAL_MCP="$REPO_ROOT/.mcp.json"
  if [ -f "$LOCAL_MCP" ]; then
    # Merge amble entry into existing .mcp.json without clobbering other entries (e.g. claws)
    if command -v jq >/dev/null; then
      jq --arg p "$MCP_PATH" --arg d "$REPO_ROOT" \
         '.mcpServers = (.mcpServers // {}) | .mcpServers.amble = {type:"stdio", command:"node", args:[$p,"--project",$d]}' \
         "$LOCAL_MCP" > "$LOCAL_MCP.tmp" && mv "$LOCAL_MCP.tmp" "$LOCAL_MCP"
    elif command -v python3 >/dev/null; then
      python3 - <<PYEOF
import json
local_mcp = "$LOCAL_MCP"
mcp_path = "$MCP_PATH"
repo_root = "$REPO_ROOT"
with open(local_mcp) as f:
    cfg = json.load(f)
cfg.setdefault("mcpServers", {})["amble"] = {
    "type": "stdio",
    "command": "node",
    "args": [mcp_path, "--project", repo_root],
}
with open(local_mcp, "w") as f:
    json.dump(cfg, f, indent=2)
PYEOF
    fi
  else
    # Create fresh .mcp.json
    cat > "$LOCAL_MCP" <<MCPEOF
{
  "mcpServers": {
    "amble": {
      "type": "stdio",
      "command": "node",
      "args": ["$MCP_PATH", "--project", "$REPO_ROOT"]
    }
  }
}
MCPEOF
  fi
  echo "  ✓ Per-project .mcp.json updated"
fi

# ─── 5. Install Claude Code slash commands ─────────────────────────────────
# Copy /amble, /amble-init, /amble-infer, /amble-graph into <claude-config>/commands/
# so they show up as slash commands in any Claude Code session. Overwrites only
# the amble*.md files — leaves all other user-defined commands untouched.
# Honors CLAUDE_CONFIG_DIR (resolved above) so alternate profiles see them too.
SLASH_CMD_SRC="$REPO_ROOT/scripts/claude-commands"
SLASH_CMD_DST="$CLAUDE_CFG_DIR/commands"

if [ -d "$SLASH_CMD_SRC" ]; then
  echo "→ Installing /amble slash commands to $SLASH_CMD_DST..."
  mkdir -p "$SLASH_CMD_DST"
  for cmd in "$SLASH_CMD_SRC"/amble*.md; do
    [ -f "$cmd" ] || continue
    cp "$cmd" "$SLASH_CMD_DST/"
  done
fi

# ─── 6. Final report ───────────────────────────────────────────────────────
echo ""
echo "╔══════════════════════════════════════════════╗"
echo "║  ✓ AMBLE installed                           ║"
echo "╚══════════════════════════════════════════════╝"
echo ""
echo "  Repo:     $REPO_ROOT"
echo "  CLI:      $(command -v amble 2>/dev/null || echo '(restart shell)')"
[ -z "$SKIP_MCP" ] && [ -n "$BACKUP" ] && echo "  MCP:      registered in $CFG"
[ -z "$SKIP_MCP" ] && [ -n "$BACKUP" ] && echo "  Backup:   $BACKUP"
[ -d "$SLASH_CMD_DST" ] && echo "  Commands: /amble, /amble-init, /amble-infer, /amble-graph, /amble-mode, /amble-bin"
echo ""
echo "Next steps (from the terminal):"
echo ""
echo "  cd ~/your-project"
echo "  amble init                # Initialize specs/ directory"
echo "  amble spec infer .        # AI-bootstrap specs from existing code"
echo "  amble graph rebuild       # Build the spec graph"
echo "  amble classify            # Risk-tier each feature"
echo "  amble spec validate       # SNF grade A-F per feature"
echo ""
echo "════════════════════════════════════════════════════════"
echo "  ⚠  IMPORTANT: Restart Claude Code NOW"
echo "     MCP tools and /amble slash commands require a"
echo "     fresh Claude Code session to become visible."
echo "     Cmd+Shift+P → Developer: Reload Window  (VS Code)"
echo "     or close and reopen the Claude Code app."
echo "════════════════════════════════════════════════════════"
echo ""
echo "Then in Claude Code, use the slash commands:"
echo "  /amble        Bootstrap everything in one go (init + infer + graph)"
echo "  /amble-init   Just init"
echo "  /amble-infer  Just spec infer"
echo "  /amble-graph  Just graph rebuild"
echo ""
