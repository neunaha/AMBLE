/**
 * Zod schema for .amble/config.yaml
 * Validated on load. `amble init` generates a valid default.
 */

import { z } from "zod/v4";

export const BudgetSchema = z.object({
  maxPerSession: z.number().positive().optional(),
  maxPerCommand: z.number().positive().optional(),
  warningThreshold: z.number().min(0).max(1).default(0.8),
});

export const AmbleConfigSchema = z.object({
  provider: z.enum(["anthropic", "openai", "ollama"]),
  model: z.string().min(1),
  apiKey: z.string().optional(),         // Actual key (saved to gitignored config)
  apiKeyEnv: z.string().optional(),       // Env var name (fallback)
  ollamaUrl: z.string().url().optional(),
  budget: BudgetSchema.optional(),
  governance: z
    .object({
      defaultTier: z
        .enum(["critical", "important", "standard", "routine"])
        .default("standard"),
    })
    .optional(),
});

export type AmbleConfig = z.infer<typeof AmbleConfigSchema>;
export type BudgetConfig = z.infer<typeof BudgetSchema>;
