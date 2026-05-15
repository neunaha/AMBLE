#!/usr/bin/env node
/**
 * amble-mcp — stdio entry point for the AMBLE MCP server.
 * Usage: amble-mcp --project /path/to/project
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createAmbleMcpServer } from "./server.js";

function parseArgs(): { projectRoot: string } {
  const args = process.argv.slice(2);
  const projectIdx = args.indexOf("--project");
  if (projectIdx !== -1 && args[projectIdx + 1]) {
    return { projectRoot: args[projectIdx + 1]! };
  }
  // Fall back to CWD so the server works without --project (global MCP registration).
  return { projectRoot: process.cwd() };
}

async function main(): Promise<void> {
  const { projectRoot } = parseArgs();
  const server = createAmbleMcpServer({ projectRoot });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`amble-mcp: fatal error: ${msg}`);
  process.exit(1);
});
