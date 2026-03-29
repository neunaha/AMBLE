#!/bin/bash
# AMBLE UAT Launcher
# Opens interactive UAT session. On exit, report is saved for evaluation.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
REPORT_LINK="$SCRIPT_DIR/latest-report.txt"
LOG_LINK="$SCRIPT_DIR/latest-log.json"

cd "$PROJECT_ROOT" || exit 1

# Check build
if [ ! -f "packages/amble/dist/cli/index.js" ]; then
  echo ""
  echo "  Error: AMBLE not built. Run: pnpm install && pnpm run build"
  echo ""
  exit 1
fi

echo ""
echo "  Starting UAT session..."
echo "  When done, type 'exit' to generate report."
echo ""

# Run UAT
npx tsx uat/runner.ts

# After exit, find the latest report and symlink it
LATEST_REPORT=$(ls -t "$SCRIPT_DIR/logs/uat-report-"*.txt 2>/dev/null | head -1)
LATEST_LOG=$(ls -t "$SCRIPT_DIR/logs/uat-"*.json 2>/dev/null | head -1)

if [ -n "$LATEST_REPORT" ]; then
  cp "$LATEST_REPORT" "$REPORT_LINK"
  echo ""
  echo "  ──────────────────────────────────────"
  echo "  Report saved: uat/latest-report.txt"
  echo "  Log saved:    uat/latest-log.json"
  echo "  ──────────────────────────────────────"
  echo ""
fi

if [ -n "$LATEST_LOG" ]; then
  cp "$LATEST_LOG" "$LOG_LINK"
fi
