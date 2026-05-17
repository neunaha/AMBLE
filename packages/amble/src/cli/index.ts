#!/usr/bin/env node

/**
 * AMBLE CLI — entry point
 *
 * Command registration order reflects the typical developer workflow:
 *   1. init      — configure project
 *   2. spec      — generate / list / show / validate / sync specs
 *   3. classify  — risk-tier governance classification (Phase 3)
 *   4. project   — manage multiple registered projects
 *   5. graph     — rebuild / impact / query the spec graph
 *   6. infer     — generate specs from existing code (reverse flow)
 *   7. sync      — detect drift between specs and tests
 */

import { createRequire } from "node:module";
import { Command } from "commander";
import { registerInitCommand } from "./commands/init.js";
import { registerBRDCommand } from "./commands/brd.js";
import { registerSpecCommands } from "./commands/spec.js";
import { registerProjectCommands } from "./commands/project.js";
import { registerGraphCommands } from "./commands/graph.js";
import { registerClassifyCommand } from "./commands/classify.js";
import { registerReviewCommand } from "./commands/review.js";
import { registerObserveCommand } from "./commands/observe.js";
import { registerVerifyCommand } from "./commands/verify.js";
import { registerInferCommand } from "./commands/infer.js";
import { registerSyncCommand } from "./commands/sync.js";

const require = createRequire(import.meta.url);
const pkg = require("../../package.json") as { version: string };

const program = new Command();

program
  .enablePositionalOptions()
  .name("amble")
  .description("AMBLE: Agent-Model-Based Lifecycle Engineering — specification-first SDLC for AI-assisted development")
  .version(pkg.version);

registerInitCommand(program);
registerBRDCommand(program);
registerSpecCommands(program);
registerClassifyCommand(program);
registerProjectCommands(program);
registerGraphCommands(program);
registerReviewCommand(program);
registerObserveCommand(program);
registerVerifyCommand(program);
registerInferCommand(program);
registerSyncCommand(program);

program.parse();
