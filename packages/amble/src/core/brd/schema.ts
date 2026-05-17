import { z } from "zod/v4";

// ─── BRD Document ────────────────────────────────────────────────────────────

export const BRDDocumentSchema = z.object({
  id: z.string().uuid(),
  type: z.literal("brd_document"),
  document_id: z.string().regex(/^BRD-[A-Z0-9-]+-\d{3,}$/),
  title: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  status: z.enum(["draft", "in_review", "approved", "archived"]),
  author: z.string().min(1),
  date_created: z.string().datetime(),
  last_updated: z.string().datetime(),
  format: z.literal("amble_universal_v1"),
  change_log: z
    .array(
      z.object({
        version: z.string(),
        date: z.string().datetime(),
        author: z.string(),
        changes: z.string(),
      }),
    )
    .default([]),
  linked_artifacts: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
}).strict();

export type BRDDocument = z.infer<typeof BRDDocumentSchema>;

// ─── Problem ─────────────────────────────────────────────────────────────────

export const ProblemSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal("problem"),
    statement: z.string().min(20),
    customer_archetype: z.string().min(1),
    current_state: z.string().min(1),
    cost_of_inaction: z.string().min(1),
    jtbd: z
      .object({
        functional: z.string().optional(),
        emotional: z.string().optional(),
        social: z.string().optional(),
      })
      .optional(),
    tags: z.array(z.string()).default([]),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict();

export type Problem = z.infer<typeof ProblemSchema>;

// ─── Objective ───────────────────────────────────────────────────────────────

export const ObjectiveSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal("objective"),
    name: z.string().min(1),
    description: z.string().min(1),
    is_primary: z.boolean(),
    strategic_alignment: z.string().optional(),
    time_horizon: z.enum(["quarter", "year", "multi_year"]).optional(),
    tags: z.array(z.string()).default([]),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict();

export type Objective = z.infer<typeof ObjectiveSchema>;

// ─── Requirement ─────────────────────────────────────────────────────────────

export const RequirementSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal("requirement"),
    human_id: z.string().regex(/^(FR|NR)-\d+$/),
    category: z.enum(["functional", "non_functional"]),
    statement: z
      .string()
      .min(1)
      .refine(
        (s) => /\b(shall|should|will|may)\b/i.test(s),
        "Requirement statement must use shall/should/will/may",
      ),
    priority: z.enum(["must", "should", "could", "wont"]),
    rationale: z.string().optional(),
    source: z.string().optional(),
    nfr_category: z
      .enum([
        "performance",
        "security",
        "scalability",
        "reliability",
        "accessibility",
        "compliance",
        "observability",
        "compatibility",
      ])
      .optional(),
    tags: z.array(z.string()).default([]),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict()
  .superRefine((req, ctx) => {
    if (req.category === "non_functional" && !req.nfr_category) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Non-functional requirements must specify nfr_category",
        path: ["nfr_category"],
      });
    }
  });

export type Requirement = z.infer<typeof RequirementSchema>;

// ─── Acceptance Criterion ────────────────────────────────────────────────────

export const AcceptanceCriterionSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal("acceptance_criterion"),
    statement: z
      .string()
      .min(1)
      .refine(
        (s) => s.length <= 500,
        "AC statement should be concise (<500 chars)",
      ),
    test_method: z
      .enum(["automated", "manual", "observation", "inspection"])
      .default("automated"),
    tags: z.array(z.string()).default([]),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict();

export type AcceptanceCriterion = z.infer<typeof AcceptanceCriterionSchema>;

// ─── Metric ──────────────────────────────────────────────────────────────────

export const MetricSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal("metric"),
    name: z.string().min(1),
    description: z.string().min(1),
    is_primary: z.boolean(),
    baseline: z.union([z.string(), z.number()]),
    target: z.union([z.string(), z.number()]),
    measurement_method: z.string().min(1),
    measurement_frequency: z
      .enum([
        "continuous",
        "daily",
        "weekly",
        "monthly",
        "quarterly",
        "on_release",
      ])
      .optional(),
    alert_threshold: z.union([z.string(), z.number()]).optional(),
    heart_dimension: z
      .enum([
        "happiness",
        "engagement",
        "adoption",
        "retention",
        "task_success",
        "none",
      ])
      .default("none"),
    is_counter_metric: z.boolean().default(false),
    tags: z.array(z.string()).default([]),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict();

export type Metric = z.infer<typeof MetricSchema>;

// ─── Stakeholder ─────────────────────────────────────────────────────────────

export const StakeholderSchema = z
  .object({
    id: z.string().uuid(),
    type: z.literal("stakeholder"),
    name: z.string().min(1),
    role: z.string().min(1),
    is_persona: z.boolean().default(false),
    persona_details: z
      .object({
        goals: z.array(z.string()).default([]),
        pains: z.array(z.string()).default([]),
        context: z.string().optional(),
      })
      .optional(),
    contact: z.string().optional(),
    tags: z.array(z.string()).default([]),
    created_at: z.string().datetime(),
    updated_at: z.string().datetime(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.is_persona && !s.persona_details) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Persona stakeholders must include persona_details",
        path: ["persona_details"],
      });
    }
  });

export type Stakeholder = z.infer<typeof StakeholderSchema>;

// ─── Discriminated union of all node types ───────────────────────────────────

export const BRDNodeSchema = z.discriminatedUnion("type", [
  BRDDocumentSchema,
  ProblemSchema,
  ObjectiveSchema,
  RequirementSchema,
  AcceptanceCriterionSchema,
  MetricSchema,
  StakeholderSchema,
]);

export type BRDNode = z.infer<typeof BRDNodeSchema>;

// ─── Edge schemas ────────────────────────────────────────────────────────────

const BaseEdgeSchema = z.object({
  id: z.string().uuid(),
  from: z.string().uuid(),
  to: z.string().uuid(),
  attributes: z.record(z.string(), z.unknown()).default({}),
  created_at: z.string().datetime(),
});

export const BRDEdgeSchema = z.discriminatedUnion("type", [
  BaseEdgeSchema.extend({ type: z.literal("validates") }),
  BaseEdgeSchema.extend({ type: z.literal("solves") }),
  BaseEdgeSchema.extend({ type: z.literal("satisfies") }),
  BaseEdgeSchema.extend({ type: z.literal("tests") }),
  BaseEdgeSchema.extend({ type: z.literal("measures") }),
  BaseEdgeSchema.extend({
    type: z.literal("stakeholds"),
    attributes: z.object({
      raci: z.enum(["responsible", "accountable", "consulted", "informed"]),
    }),
  }),
  BaseEdgeSchema.extend({
    type: z.literal("refines_to"),
    attributes: z.object({
      target_kind: z.literal("spec_feature"),
      target_path: z.string(),
    }),
  }),
]);

export type BRDEdge = z.infer<typeof BRDEdgeSchema>;

// ─── Freeform sections ───────────────────────────────────────────────────────

// Not .strict() — extensible for v0.2
export const FreeformSectionsSchema = z.object({
  executive_summary_what: z.string().default(""),
  executive_summary_why_now: z.string().default(""),
  executive_summary_expected_outcome: z.string().default(""),
  vision_north_star: z.string().default(""),
  vision_strategic_alignment: z.string().default(""),
  vision_time_horizon: z.string().default(""),
  vision_existing_initiatives: z.string().default(""),
  problem_statement: z.string().default(""),
  problem_who_experiences: z.string().default(""),
  problem_current_state: z.string().default(""),
  problem_cost_of_inaction: z.string().default(""),
  problem_evidence: z.array(z.string()).default([]),
  problem_jtbd_functional: z.string().default(""),
  problem_jtbd_emotional: z.string().default(""),
  problem_jtbd_social: z.string().default(""),
  primary_users: z
    .array(
      z.object({
        persona: z.string(),
        description: z.string(),
        primary_need: z.string(),
      }),
    )
    .default([]),
  secondary_stakeholders: z
    .array(
      z.object({
        role: z.string(),
        interest: z.string(),
        raci: z.string(),
      }),
    )
    .default([]),
  raci_responsible: z.string().default(""),
  raci_accountable: z.string().default(""),
  raci_consulted: z.string().default(""),
  raci_informed: z.string().default(""),
  scope_in: z.array(z.string()).default([]),
  scope_out: z.array(z.string()).default([]),
  dependencies: z
    .array(
      z.object({
        dependency: z.string(),
        owner: z.string(),
        type: z.string(),
        risk: z.string(),
      }),
    )
    .default([]),
  constraints_technical: z.string().default(""),
  constraints_architectural: z.string().default(""),
  constraints_regulatory: z.string().default(""),
  constraints_timeline: z.string().default(""),
  constraints_budget: z.string().default(""),
  solution_narrative: z.string().default(""),
  press_release: z.string().default(""),
  customer_journey: z.array(z.string()).default([]),
  key_capabilities: z
    .array(z.object({ user_goal: z.string(), capability: z.string() }))
    .default([]),
  functional_requirements: z
    .array(
      z.object({
        id: z.string(),
        statement: z.string(),
        priority: z.string(),
        ac: z.string(),
        source: z.string(),
      }),
    )
    .default([]),
  non_functional_requirements: z
    .array(z.object({ category: z.string(), requirement: z.string() }))
    .default([]),
  deferred_requirements: z.array(z.string()).default([]),
  primary_metric: z
    .object({
      metric: z.string(),
      baseline: z.string(),
      target: z.string(),
      measurement_method: z.string(),
      measurement_frequency: z.string(),
    })
    .default({
      metric: "",
      baseline: "",
      target: "",
      measurement_method: "",
      measurement_frequency: "",
    }),
  secondary_metrics: z
    .array(
      z.object({
        metric: z.string(),
        baseline: z.string(),
        target: z.string(),
        alert_threshold: z.string(),
      }),
    )
    .default([]),
  heart_mapping: z
    .object({
      happiness: z.string(),
      engagement: z.string(),
      adoption: z.string(),
      retention: z.string(),
      task_success: z.string(),
    })
    .default({
      happiness: "",
      engagement: "",
      adoption: "",
      retention: "",
      task_success: "",
    }),
  counter_metrics: z.array(z.string()).default([]),
  riskiest_assumption: z.string().default(""),
  risk_register: z
    .array(
      z.object({
        risk: z.string(),
        likelihood: z.string(),
        impact: z.string(),
        mitigation: z.string(),
        owner: z.string(),
      }),
    )
    .default([]),
  assumption_register: z
    .array(
      z.object({
        assumption: z.string(),
        confidence: z.string(),
        validation_plan: z.string(),
        status: z.string(),
      }),
    )
    .default([]),
  competitors: z
    .array(
      z.object({
        solution: z.string(),
        approach: z.string(),
        strengths: z.string(),
        weaknesses: z.string(),
      }),
    )
    .default([]),
  differentiator: z.string().default(""),
  why_us: z.string().default(""),
  why_now: z.string().default(""),
  research_conducted: z.array(z.string()).default([]),
  key_findings: z.array(z.string()).default([]),
  customer_quotes: z
    .array(z.object({ quote: z.string(), attribution: z.string() }))
    .default([]),
  phasing: z
    .array(
      z.object({
        version: z.string(),
        capabilities: z.string(),
        effort: z.string(),
      }),
    )
    .default([]),
  rollout_strategy: z.string().default(""),
  testing_approach: z.array(z.string()).default([]),
  effort_estimate: z
    .array(
      z.object({
        initiative: z.string(),
        person_days: z.number(),
        notes: z.string(),
      }),
    )
    .default([]),
  budget: z
    .object({
      people: z.string(),
      external_costs: z.string(),
      tools: z.string(),
      cost_of_delay: z.string(),
    })
    .default({ people: "", external_costs: "", tools: "", cost_of_delay: "" }),
  decisions_log: z
    .array(
      z.object({
        decision: z.string(),
        rationale: z.string(),
        when: z.string(),
        reversibility: z.string(),
      }),
    )
    .default([]),
  glossary: z
    .array(z.object({ term: z.string(), definition: z.string() }))
    .default([]),
  appendix_linked_artifacts: z.array(z.string()).default([]),
  appendix_reference_frameworks: z.array(z.string()).default([]),
  appendix_graph_schema_preview: z.string().default(""),
});

export type FreeformSections = z.infer<typeof FreeformSectionsSchema>;

// ─── BRD Fragment (the persisted file shape) ─────────────────────────────────

export const BRDFragmentSchema = z
  .object({
    schema_version: z.literal(1),
    amble_version: z.string().regex(/^\d+\.\d+\.\d+$/),
    brd_name: z.string().min(1),
    document: BRDDocumentSchema,
    // MVP: empty arrays; typed BRDNode / BRDEdge in v0.2
    nodes: z.array(z.unknown()).default([]),
    edges: z.array(z.unknown()).default([]),
    freeform_sections: FreeformSectionsSchema,
    metadata: z
      .object({
        created_at: z.string().datetime(),
        last_modified: z.string().datetime(),
        modifier: z.string().default(""),
      })
      .optional(),
  })
  .strict();

export type BRDFragment = z.infer<typeof BRDFragmentSchema>;
