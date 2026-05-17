import { describe, it, expect } from "vitest";
import {
  BRDDocumentSchema,
  BRDFragmentSchema,
  FreeformSectionsSchema,
} from "../src/core/brd/schema.js";

const NOW = new Date().toISOString();

const VALID_DOC = {
  id: "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  type: "brd_document" as const,
  document_id: "BRD-TEST-001",
  title: "Test BRD",
  version: "1.0.0",
  status: "draft" as const,
  author: "Tester",
  date_created: NOW,
  last_updated: NOW,
  format: "amble_universal_v1" as const,
  created_at: NOW,
  updated_at: NOW,
};

describe("BRDDocumentSchema", () => {
  it("round-trips a valid document", () => {
    const result = BRDDocumentSchema.parse(VALID_DOC);
    expect(result.id).toBe("f47ac10b-58cc-4372-a567-0e02b2c3d479");
    expect(result.type).toBe("brd_document");
    expect(result.document_id).toBe("BRD-TEST-001");
    expect(result.title).toBe("Test BRD");
    expect(result.version).toBe("1.0.0");
    expect(result.status).toBe("draft");
    expect(result.author).toBe("Tester");
    expect(result.format).toBe("amble_universal_v1");
    expect(result.change_log).toEqual([]);
    expect(result.linked_artifacts).toEqual([]);
    expect(result.tags).toEqual([]);
  });

  it("rejects document_id missing project code (BRD-001)", () => {
    expect(() =>
      BRDDocumentSchema.parse({ ...VALID_DOC, document_id: "BRD-001" }),
    ).toThrow();
  });

  it("rejects document_id with lowercase project code (BRD-amble-001)", () => {
    expect(() =>
      BRDDocumentSchema.parse({ ...VALID_DOC, document_id: "BRD-amble-001" }),
    ).toThrow();
  });

  it("rejects document_id with too-short number suffix (BRD-AMBLE-1)", () => {
    expect(() =>
      BRDDocumentSchema.parse({ ...VALID_DOC, document_id: "BRD-AMBLE-1" }),
    ).toThrow();
  });

  it("rejects document with unknown extra keys (strict mode)", () => {
    expect(() =>
      BRDDocumentSchema.parse({
        ...VALID_DOC,
        unexpected_field: "foo",
      }),
    ).toThrow();
  });

  it("accepts document_id with valid multi-segment project code", () => {
    const result = BRDDocumentSchema.parse({
      ...VALID_DOC,
      document_id: "BRD-AMBLE-001",
    });
    expect(result.document_id).toBe("BRD-AMBLE-001");
  });

  it("rejects empty title", () => {
    expect(() =>
      BRDDocumentSchema.parse({ ...VALID_DOC, title: "" }),
    ).toThrow();
  });

  it("rejects invalid semver version", () => {
    expect(() =>
      BRDDocumentSchema.parse({ ...VALID_DOC, version: "1.0" }),
    ).toThrow();
  });

  it("rejects invalid status value", () => {
    expect(() =>
      BRDDocumentSchema.parse({ ...VALID_DOC, status: "pending" }),
    ).toThrow();
  });
});

describe("FreeformSectionsSchema", () => {
  it("accepts completely empty object with all defaults", () => {
    const result = FreeformSectionsSchema.parse({});
    expect(result.executive_summary_what).toBe("");
    expect(result.executive_summary_why_now).toBe("");
    expect(result.executive_summary_expected_outcome).toBe("");
    expect(result.vision_north_star).toBe("");
    expect(result.problem_evidence).toEqual([]);
    expect(result.scope_in).toEqual([]);
    expect(result.scope_out).toEqual([]);
    expect(result.dependencies).toEqual([]);
    expect(result.primary_users).toEqual([]);
    expect(result.secondary_stakeholders).toEqual([]);
    expect(result.customer_quotes).toEqual([]);
    expect(result.glossary).toEqual([]);
  });

  it("preserves provided string fields", () => {
    const result = FreeformSectionsSchema.parse({
      problem_statement: "There is a real problem here.",
      differentiator: "We are different.",
    });
    expect(result.problem_statement).toBe("There is a real problem here.");
    expect(result.differentiator).toBe("We are different.");
  });

  it("accepts full primary_metric object", () => {
    const result = FreeformSectionsSchema.parse({
      primary_metric: {
        metric: "DAU",
        baseline: "1000",
        target: "5000",
        measurement_method: "analytics",
        measurement_frequency: "daily",
      },
    });
    expect(result.primary_metric.metric).toBe("DAU");
  });

  it("defaults heart_mapping to empty strings", () => {
    const result = FreeformSectionsSchema.parse({});
    expect(result.heart_mapping.happiness).toBe("");
    expect(result.heart_mapping.engagement).toBe("");
    expect(result.heart_mapping.adoption).toBe("");
    expect(result.heart_mapping.retention).toBe("");
    expect(result.heart_mapping.task_success).toBe("");
  });

  it("defaults budget to empty strings", () => {
    const result = FreeformSectionsSchema.parse({});
    expect(result.budget.people).toBe("");
    expect(result.budget.external_costs).toBe("");
    expect(result.budget.tools).toBe("");
    expect(result.budget.cost_of_delay).toBe("");
  });
});

describe("BRDFragmentSchema", () => {
  it("accepts a minimal valid fragment with empty defaults", () => {
    const result = BRDFragmentSchema.parse({
      schema_version: 1,
      amble_version: "0.6.0",
      brd_name: "test-brd",
      document: VALID_DOC,
      freeform_sections: {},
    });
    expect(result.schema_version).toBe(1);
    expect(result.amble_version).toBe("0.6.0");
    expect(result.brd_name).toBe("test-brd");
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.metadata).toBeUndefined();
  });

  it("accepts nodes and edges arrays", () => {
    const result = BRDFragmentSchema.parse({
      schema_version: 1,
      amble_version: "0.6.0",
      brd_name: "test-brd",
      document: VALID_DOC,
      nodes: [{ id: "abc", type: "problem" }],
      edges: [{ id: "e1", type: "solves" }],
      freeform_sections: {},
    });
    expect(result.nodes).toHaveLength(1);
    expect(result.edges).toHaveLength(1);
  });

  it("accepts optional metadata block", () => {
    const result = BRDFragmentSchema.parse({
      schema_version: 1,
      amble_version: "0.6.0",
      brd_name: "test-brd",
      document: VALID_DOC,
      freeform_sections: {},
      metadata: {
        created_at: NOW,
        last_modified: NOW,
        modifier: "tester",
      },
    });
    expect(result.metadata?.modifier).toBe("tester");
  });

  it("rejects schema_version other than 1", () => {
    expect(() =>
      BRDFragmentSchema.parse({
        schema_version: 2,
        amble_version: "0.6.0",
        brd_name: "test-brd",
        document: VALID_DOC,
        freeform_sections: {},
      }),
    ).toThrow();
  });

  it("rejects unknown extra keys (strict mode)", () => {
    expect(() =>
      BRDFragmentSchema.parse({
        schema_version: 1,
        amble_version: "0.6.0",
        brd_name: "test-brd",
        document: VALID_DOC,
        freeform_sections: {},
        unexpected_field: "foo",
      }),
    ).toThrow();
  });

  it("rejects missing brd_name", () => {
    expect(() =>
      BRDFragmentSchema.parse({
        schema_version: 1,
        amble_version: "0.6.0",
        document: VALID_DOC,
        freeform_sections: {},
      }),
    ).toThrow();
  });

  it("rejects invalid amble_version format", () => {
    expect(() =>
      BRDFragmentSchema.parse({
        schema_version: 1,
        amble_version: "0.6",
        brd_name: "test-brd",
        document: VALID_DOC,
        freeform_sections: {},
      }),
    ).toThrow();
  });
});
