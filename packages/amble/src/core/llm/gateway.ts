/**
 * LLM Gateway — claude -p subprocess backend (ADR-023).
 * All AI calls spawn `claude -p --output-format json` as a child process.
 * Auth: inherits Claude Code's local auth (no API key needed).
 */

import { spawn, spawnSync } from 'node:child_process';
import type {
  LLMGateway,
  LLMGatewayOptions,
  LLMMessage,
  LLMResponse,
  LLMCostEstimate,
  LLMProvider,
} from '../interfaces/index.js';
import { logger } from '../../utils/logger.js';

const MODULE = 'core/llm/gateway';
const DEFAULT_MODEL = 'claude-sonnet-4-6';

interface GatewayConfig {
  readonly model?: string;
  readonly budget?: { readonly maxPerSession?: number };
}

interface InternalGateway extends LLMGateway {
  _setSpendForTesting(amount: number): void;
}

function buildPrompt(messages: readonly LLMMessage[]): string {
  const system = messages.find(m => m.role === 'system');
  const userMsgs = messages.filter(m => m.role !== 'system');
  const parts: string[] = [];
  if (system) parts.push(system.content);
  parts.push(...userMsgs.map(m => m.content));
  return parts.join('\n\n');
}

function buildOfflineTemplate(intentText: string): string {
  const featureName = extractFeatureName(intentText);
  return `Feature: ${featureName}
  ${intentText}

  # [OFFLINE MODE] This is a template. Edit the scenarios below to match your intent.
  # Remove this comment block when done.
  # Run 'amble spec generate' without --offline to use AI generation.

  Scenario: Happy path — successful operation
    Given a valid precondition
    When the user performs the main action
    Then the expected outcome occurs

  Scenario: Error case — invalid input
    Given an invalid precondition
    When the user performs the main action
    Then an appropriate error is returned

  Scenario Outline: Parameterized variations
    Given a precondition with "<input>"
    When the user performs the action
    Then the result is "<expected>"

    Examples:
      | input   | expected |
      | valid   | success  |
      | invalid | error    |
      | empty   | error    |
`;
}

function extractFeatureName(intent: string): string {
  const firstLine = intent.split('\n')[0] ?? intent;
  const cleaned = firstLine
    .replace(/^generate\s+(gherkin\s+)?(specifications?\s+)?(for\s+)?/i, '')
    .replace(/['"]/g, '')
    .trim();
  const capped = cleaned.length > 60 ? cleaned.slice(0, 60) + '...' : cleaned;
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}

export function createGateway(config: GatewayConfig): InternalGateway {
  const model = config.model ?? DEFAULT_MODEL;
  let totalSpend = 0;

  const gateway: InternalGateway = {
    async chat(messages: readonly LLMMessage[], options?: LLMGatewayOptions): Promise<LLMResponse> {
      // Offline mode
      if (options?.offline) {
        logger.debug(MODULE, 'Offline mode — returning template');
        const userMsg = messages.find(m => m.role === 'user');
        const intent = userMsg?.content ?? 'Feature description';
        return {
          content: buildOfflineTemplate(intent),
          model: 'offline',
          usage: { inputTokens: 0, outputTokens: 0 },
        };
      }

      // Dry-run mode
      if (options?.dryRun) {
        logger.debug(MODULE, 'Dry-run mode — would spawn claude -p');
        return {
          content: `[dry-run] Would spawn: claude -p --output-format json --model ${model}`,
          model: 'dry-run',
          usage: { inputTokens: 0, outputTokens: 0 },
        };
      }

      // Budget enforcement (post-hoc from previous calls)
      const budgetLimit = options?.budget ?? config.budget?.maxPerSession;
      if (budgetLimit !== undefined && totalSpend >= budgetLimit) {
        logger.warn(MODULE, 'Budget exceeded', { spent: totalSpend, limit: budgetLimit });
        throw new Error(
          `Budget exceeded: spent $${totalSpend.toFixed(4)}, limit $${budgetLimit.toFixed(4)}. Use --budget to increase or --offline to skip AI.`
        );
      }

      const prompt = buildPrompt(messages);
      logger.debug(MODULE, 'Spawning claude -p', { model });

      return new Promise((resolve, reject) => {
        const child = spawn('claude', ['-p', '--output-format', 'json', '--model', model], {
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';

        child.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
        child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });

        child.on('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'ENOENT') {
            reject(new Error('Claude Code CLI not found. Install Claude Code: https://docs.claude.com/claude-code'));
          } else {
            reject(err);
          }
        });

        child.on('close', (code: number) => {
          if (code !== 0) {
            reject(new Error(`claude -p exited with code ${code}: ${stderr.slice(0, 500)}`));
            return;
          }
          try {
            const data = JSON.parse(stdout) as {
              result: string;
              total_cost_usd?: number;
              usage?: { input_tokens: number; output_tokens: number };
            };
            const cost = data.total_cost_usd ?? 0;
            totalSpend += cost;
            logger.debug(MODULE, 'claude -p response', { cost, totalSpend });
            resolve({
              content: data.result,
              model,
              usage: {
                inputTokens: data.usage?.input_tokens ?? 0,
                outputTokens: data.usage?.output_tokens ?? 0,
              },
            });
          } catch {
            reject(new Error(`Failed to parse claude -p output: ${stdout.slice(0, 200)}`));
          }
        });

        child.stdin.write(prompt);
        child.stdin.end();
      });
    },

    estimateCost(_messages: readonly LLMMessage[]): LLMCostEstimate {
      // Pre-call estimation not possible with claude -p subprocess
      return { estimatedInputTokens: 0, estimatedOutputTokens: 0, estimatedCostUsd: 0 };
    },

    async isAvailable(): Promise<boolean> {
      try {
        const result = spawnSync('claude', ['--version'], { timeout: 2000 });
        return result.status === 0;
      } catch {
        return false;
      }
    },

    getProvider(): LLMProvider {
      return 'anthropic';
    },

    getTotalSpend(): number {
      return totalSpend;
    },

    _setSpendForTesting(amount: number): void {
      totalSpend = amount;
    },
  };

  return gateway;
}
