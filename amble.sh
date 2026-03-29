#!/bin/bash
# Quick launcher for AMBLE CLI during development
# Usage: ./amble.sh init | ./amble.sh spec generate --intent "..." --name "..."

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLI_PATH="$SCRIPT_DIR/packages/amble/dist/cli/index.js"

if [ ! -f "$CLI_PATH" ]; then
  echo ""
  echo "  Error: AMBLE has not been built yet."
  echo ""
  echo "  Run these commands first:"
  echo "    pnpm install"
  echo "    pnpm run build"
  echo ""
  exit 1
fi

node "$CLI_PATH" "$@"
