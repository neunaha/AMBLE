import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';

// Mock node:child_process BEFORE importing gateway
vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  spawnSync: vi.fn(),
}));

import { spawn, spawnSync } from 'node:child_process';
import { createGateway } from '../src/core/llm/gateway.js';

const mockSpawn = vi.mocked(spawn);
const mockSpawnSync = vi.mocked(spawnSync);

/** Creates a mock child process that emits the given stdout/stderr/exitCode */
function makeChild(options: {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  errorCode?: string;
}) {
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  const child = new EventEmitter() as EventEmitter & {
    stdin: { write: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
    stdout: EventEmitter;
    stderr: EventEmitter;
  };
  child.stdin = { write: vi.fn(), end: vi.fn() };
  child.stdout = stdout;
  child.stderr = stderr;

  setTimeout(() => {
    if (options.errorCode) {
      const err = new Error('spawn ENOENT') as NodeJS.ErrnoException;
      err.code = options.errorCode;
      child.emit('error', err);
      return;
    }
    if (options.stdout) child.stdout.emit('data', Buffer.from(options.stdout));
    if (options.stderr) child.stderr.emit('data', Buffer.from(options.stderr));
    child.emit('close', options.exitCode ?? 0);
  }, 0);

  return child;
}

const validResponse = JSON.stringify({
  result: 'Feature: Login\n  Scenario: Happy path',
  total_cost_usd: 0.0012,
  usage: { input_tokens: 100, output_tokens: 50 },
});

describe('LLM gateway — claude -p subprocess backend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSpawnSync.mockReturnValue({ status: 0, stdout: Buffer.from('claude 1.0'), stderr: Buffer.from('') } as ReturnType<typeof spawnSync>);
  });

  describe('chat() — subprocess path', () => {
    it('spawns claude with correct args and returns parsed response', async () => {
      mockSpawn.mockReturnValue(makeChild({ stdout: validResponse }) as ReturnType<typeof spawn>);
      const gw = createGateway({ model: 'claude-sonnet-4-6' });
      const resp = await gw.chat([{ role: 'user', content: 'Generate login specs' }]);
      expect(mockSpawn).toHaveBeenCalledWith(
        'claude',
        ['-p', '--output-format', 'json', '--model', 'claude-sonnet-4-6'],
        expect.objectContaining({ stdio: ['pipe', 'pipe', 'pipe'] })
      );
      expect(resp.content).toContain('Feature: Login');
      expect(resp.usage.inputTokens).toBe(100);
      expect(resp.usage.outputTokens).toBe(50);
    });

    it('accumulates spend from total_cost_usd in response', async () => {
      mockSpawn.mockReturnValue(makeChild({ stdout: validResponse }) as ReturnType<typeof spawn>);
      const gw = createGateway({});
      await gw.chat([{ role: 'user', content: 'hello' }]);
      expect(gw.getTotalSpend()).toBeCloseTo(0.0012);
    });

    it('throws with helpful message when claude binary not found (ENOENT)', async () => {
      mockSpawn.mockReturnValue(makeChild({ errorCode: 'ENOENT' }) as ReturnType<typeof spawn>);
      const gw = createGateway({});
      await expect(gw.chat([{ role: 'user', content: 'hello' }])).rejects.toThrow('Claude Code CLI not found');
    });

    it('throws when claude exits non-zero, includes stderr', async () => {
      mockSpawn.mockReturnValue(makeChild({ exitCode: 1, stderr: 'rate limit exceeded' }) as ReturnType<typeof spawn>);
      const gw = createGateway({});
      await expect(gw.chat([{ role: 'user', content: 'hello' }])).rejects.toThrow('exited with code 1');
    });

    it('throws when stdout is not valid JSON', async () => {
      mockSpawn.mockReturnValue(makeChild({ stdout: 'not json at all' }) as ReturnType<typeof spawn>);
      const gw = createGateway({});
      await expect(gw.chat([{ role: 'user', content: 'hello' }])).rejects.toThrow('Failed to parse claude -p output');
    });
  });

  describe('offline mode', () => {
    it('returns Gherkin template without spawning subprocess', async () => {
      const gw = createGateway({});
      const resp = await gw.chat([{ role: 'user', content: 'User login' }], { offline: true });
      expect(mockSpawn).not.toHaveBeenCalled();
      expect(resp.model).toBe('offline');
      expect(resp.content).toContain('Feature:');
      expect(resp.content).toContain('OFFLINE MODE');
    });
  });

  describe('dry-run mode', () => {
    it('returns mock without spawning subprocess', async () => {
      const gw = createGateway({});
      const resp = await gw.chat([{ role: 'user', content: 'hello' }], { dryRun: true });
      expect(mockSpawn).not.toHaveBeenCalled();
      expect(resp.model).toBe('dry-run');
      expect(resp.content).toContain('dry-run');
    });
  });

  describe('budget enforcement', () => {
    it('throws BudgetExceeded when totalSpend >= limit', async () => {
      const gw = createGateway({ budget: { maxPerSession: 1.0 } });
      gw._setSpendForTesting(1.5);
      await expect(gw.chat([{ role: 'user', content: 'hello' }], { budget: 1.0 })).rejects.toThrow('Budget exceeded');
    });

    it('does not block when spend is within budget', async () => {
      mockSpawn.mockReturnValue(makeChild({ stdout: validResponse }) as ReturnType<typeof spawn>);
      const gw = createGateway({ budget: { maxPerSession: 100 } });
      gw._setSpendForTesting(0);
      await expect(gw.chat([{ role: 'user', content: 'hello' }])).resolves.toBeDefined();
    });
  });

  describe('isAvailable()', () => {
    it('returns true when claude --version exits 0', async () => {
      mockSpawnSync.mockReturnValue({ status: 0 } as ReturnType<typeof spawnSync>);
      const gw = createGateway({});
      expect(await gw.isAvailable()).toBe(true);
    });

    it('returns false when claude --version exits non-zero', async () => {
      mockSpawnSync.mockReturnValue({ status: 1 } as ReturnType<typeof spawnSync>);
      const gw = createGateway({});
      expect(await gw.isAvailable()).toBe(false);
    });
  });
});
