#!/usr/bin/env node

/**
 * AMBLE CLI — entry point
 */

import { Command } from "commander";
import { registerInitCommand } from "./commands/init.js";
import { registerSpecCommands } from "./commands/spec.js";

const program = new Command();

program
  .name("amble")
  .description("AMBLE: Agent-Model-Based Lifecycle Engineering — specification-first SDLC for AI-assisted development")
  .version("0.1.0");

registerInitCommand(program);
registerSpecCommands(program);

program.parse();
