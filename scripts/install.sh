#!/usr/bin/env bash
# AMBLE installer — one-command bootstrap
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/divyansh2508/AMBLE/main/scripts/install.sh | bash
#
# Environment overrides:
#   AMBLE_INSTALL_DIR   target directory (default: ~/.amble)
#   AMBLE_BRANCH        git branch to checkout (default: main)
#   AMBLE_SKIP_MCP      set to 1 to skip Claude Code MCP registration

set -euo pipefail

INSTALL_DIR="${AMBLE_INSTALL_DIR:-$HOME/.amble}"
BRANCH="${AMBLE_BRANCH:-main}"

echo ""
echo "╔══════════════════════════════════════════════╗"
echo "║  AMBLE installer                             ║"
echo "║  https://github.com/divyansh2508/AMBLE       ║"
echo "╚══════════════════════════════════════════════╝"
echo ""

# ─── 1. Prerequisites ──────────────────────────────────────────────────────
echo "→ Checking prerequisites..."

if ! command -v git >/dev/null; then
  echo "✗ git not found. Install: https://git-scm.com/downloads"
  exit 1
fi

if ! command -v node >/dev/null; then
  echo "✗ node not found. Install Node 22+: https://nodejs.org/"
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "✗ Node $NODE_MAJOR detected. AMBLE requires Node 22+."
  exit 1
fi

if ! command -v claude >/dev/null; then
  echo "✗ claude CLI not found."
  echo ""
  echo "  AMBLE uses Claude Code's local auth — install Claude Code first:"
  echo "  https://docs.claude.com/claude-code"
  exit 1
fi

echo "  ✓ git:    $(git --version | awk '{print $3}')"
echo "  ✓ node:   $(node --version)"
echo "  ✓ claude: installed"

# ─── 2. Clone or update ────────────────────────────────────────────────────
echo ""
if [ -d "$INSTALL_DIR/.git" ]; then
  echo "→ AMBLE already cloned at $INSTALL_DIR — updating to latest $BRANCH..."
  git -C "$INSTALL_DIR" fetch --depth=1 origin "$BRANCH"
  git -C "$INSTALL_DIR" reset --hard "origin/$BRANCH"
else
  echo "→ Cloning AMBLE to $INSTALL_DIR (branch: $BRANCH)..."
  git clone --depth=1 --branch "$BRANCH" \
    https://github.com/divyansh2508/AMBLE.git "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"

# ─── 3. Delegate to setup-local.sh ─────────────────────────────────────────
echo ""
echo "→ Running setup-local.sh..."
echo ""
exec bash "$INSTALL_DIR/scripts/setup-local.sh"
