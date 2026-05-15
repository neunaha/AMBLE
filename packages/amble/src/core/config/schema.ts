/**
 * Zod schema for .amble/config.yaml
 * Validated on load. `amble init` generates a valid default.
 */

import { z } from "zod/v4";

export const BudgetSchema = z.object({
  maxPerSession: z.number().positive().optional(),
});

export const AmbleConfigSchema = z.object({
  model: z.string().min(1).default('claude-sonnet-4-6'),
  budget: BudgetSchema.optional(),
});

export type AmbleConfig = z.infer<typeof AmbleConfigSchema>;
export type BudgetConfig = z.infer<typeof BudgetSchema>;
