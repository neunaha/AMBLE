import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderBRD } from '../src/core/brd/render.js';
import type { BRDFragment } from '../src/core/brd/schema.js';

const NOW = new Date().toISOString();

const VALID_DOC = {
  id: '00000000-0000-0000-0000-000000000001',
  type: 'brd_document' as const,
  document_id: 'BRD-TEST-001',
  title: 'Test BRD',
  version: '1.0.0',
  status: 'draft' as const,
  author: 'Tester',
  date_created: NOW,
  last_updated: NOW,
  format: 'amble_universal_v1' as const,
  change_log: [],
  linked_artifacts: [],
  tags: [],
  created_at: NOW,
  updated_at: NOW,
};

const EMPTY_FREEFORM = {
  executive_summary_what: '',
  executive_summary_why_now: '',
  executive_summary_expected_outcome: '',
  vision_north_star: '',
  vision_strategic_alignment: '',
  vision_time_horizon: '',
  vision_existing_initiatives: '',
  problem_statement: '',
  problem_who_experiences: '',
  problem_current_state: '',
  problem_cost_of_inaction: '',
  problem_evidence: [] as string[],
  problem_jtbd_functional: '',
  problem_jtbd_emotional: '',
  problem_jtbd_social: '',
  primary_users: [] as Array<{ persona: string; description: string; primary_need: string }>,
  secondary_stakeholders: [] as Array<{ role: string; interest: string; raci: string }>,
  raci_responsible: '',
  raci_accountable: '',
  raci_consulted: '',
  raci_informed: '',
  scope_in: [] as string[],
  scope_out: [] as string[],
  dependencies: [] as Array<{ dependency: string; owner: string; type: string; risk: string }>,
  constraints_technical: '',
  constraints_architectural: '',
  constraints_regulatory: '',
  constraints_timeline: '',
  constraints_budget: '',
  solution_narrative: '',
  press_release: '',
  customer_journey: [] as string[],
  key_capabilities: [] as Array<{ user_goal: string; capability: string }>,
  functional_requirements: [] as Array<{ id: string; statement: string; priority: string; ac: string; source: string }>,
  non_functional_requirements: [] as Array<{ category: string; requirement: string }>,
  deferred_requirements: [] as string[],
  primary_metric: { metric: '', baseline: '', target: '', measurement_method: '', measurement_frequency: '' },
  secondary_metrics: [] as Array<{ metric: string; baseline: string; target: string; alert_threshold: string }>,
  heart_mapping: { happiness: '', engagement: '', adoption: '', retention: '', task_success: '' },
  counter_metrics: [] as string[],
  riskiest_assumption: '',
  risk_register: [] as Array<{ risk: string; likelihood: string; impact: string; mitigation: string; owner: string }>,
  assumption_register: [] as Array<{ assumption: string; confidence: string; validation_plan: string; status: string }>,
  competitors: [] as Array<{ solution: string; approach: string; strengths: string; weaknesses: string }>,
  differentiator: '',
  why_us: '',
  why_now: '',
  research_conducted: [] as string[],
  key_findings: [] as string[],
  customer_quotes: [] as Array<{ quote: string; attribution: string }>,
  phasing: [] as Array<{ version: string; capabilities: string; effort: string }>,
  rollout_strategy: '',
  testing_approach: [] as string[],
  effort_estimate: [] as Array<{ initiative: string; person_days: number; notes: string }>,
  budget: { people: '', external_costs: '', tools: '', cost_of_delay: '' },
  decisions_log: [] as Array<{ decision: string; rationale: string; when: string; reversibility: string }>,
  glossary: [] as Array<{ term: string; definition: string }>,
  appendix_linked_artifacts: [] as string[],
  appendix_reference_frameworks: [] as string[],
  appendix_graph_schema_preview: '',
};

const minimalFragment: BRDFragment = {
  schema_version: 1,
  amble_version: '0.5.0',
  brd_name: 'test',
  document: VALID_DOC,
  nodes: [],
  edges: [],
  freeform_sections: EMPTY_FREEFORM,
};

describe('renderBRD', () => {
  it('produces all 16 section headings with minimal fragment', () => {
    const output = renderBRD(minimalFragment);
    const sectionHeadings = output.split('\n').filter(l => l.match(/^## \d+\./));
    expect(sectionHeadings).toHaveLength(16);
  });

  it('includes TBD markers for empty sections', () => {
    const output = renderBRD(minimalFragment);
    expect(output).toContain('*TBD — fill in this section.*');
  });

  it('is deterministic — same input produces byte-equal output', () => {
    expect(renderBRD(minimalFragment)).toBe(renderBRD(minimalFragment));
  });

  it('render.ts source contains no "claude" substring (no subprocess calls)', () => {
    const renderSrc = readFileSync(
      join(process.cwd(), 'src/core/brd/render.ts'),
      'utf-8',
    );
    expect(renderSrc).not.toContain('claude');
  });

  it('§8.3 verbatim requirements language block is present', () => {
    const output = renderBRD(minimalFragment);
    expect(output).toContain('**shall** — mandatory requirement; binding; violation is a defect');
    expect(output).toContain('**should** — strong recommendation');
    expect(output).toContain('**will** — future expectation');
    expect(output).toContain('**may** — optional');
  });

  it('HEART table contains all 5 dimensions', () => {
    const output = renderBRD(minimalFragment);
    expect(output).toContain('Happiness');
    expect(output).toContain('Engagement');
    expect(output).toContain('Adoption');
    expect(output).toContain('Retention');
    expect(output).toContain('Task Success');
  });

  it('fully-seeded fragment: problem_statement appears after §4 heading', () => {
    const seeded: BRDFragment = {
      ...minimalFragment,
      freeform_sections: {
        ...EMPTY_FREEFORM,
        problem_statement: 'Users cannot export their data in bulk.',
        primary_users: [{ persona: 'Admin', description: 'System admin', primary_need: 'Bulk export' }],
        scope_in: ['CSV export', 'JSON export'],
      },
    };
    const output = seeded ? renderBRD(seeded) : '';
    const sec4Index = output.indexOf('## 4. Problem Definition');
    const problemIdx = output.indexOf('Users cannot export their data in bulk.');
    expect(sec4Index).toBeGreaterThan(-1);
    expect(problemIdx).toBeGreaterThan(sec4Index);
  });

  it('fully-seeded fragment: primary_users appear after §5 heading', () => {
    const seeded: BRDFragment = {
      ...minimalFragment,
      freeform_sections: {
        ...EMPTY_FREEFORM,
        primary_users: [{ persona: 'Admin', description: 'System admin', primary_need: 'Bulk export' }],
      },
    };
    const output = renderBRD(seeded);
    const sec5Index = output.indexOf('## 5. Stakeholders & Users');
    const adminIdx = output.indexOf('Admin');
    expect(sec5Index).toBeGreaterThan(-1);
    expect(adminIdx).toBeGreaterThan(sec5Index);
  });

  it('fully-seeded fragment: scope_in items appear after §6 heading', () => {
    const seeded: BRDFragment = {
      ...minimalFragment,
      freeform_sections: {
        ...EMPTY_FREEFORM,
        scope_in: ['CSV export', 'JSON export'],
      },
    };
    const output = renderBRD(seeded);
    const sec6Index = output.indexOf('## 6. Scope & Boundaries');
    const csvIdx = output.indexOf('CSV export');
    expect(sec6Index).toBeGreaterThan(-1);
    expect(csvIdx).toBeGreaterThan(sec6Index);
  });

  it('output starts with the HTML comment header', () => {
    const output = renderBRD(minimalFragment);
    expect(output.startsWith('<!-- Rendered from brd/test/.amble/fragment.json')).toBe(true);
  });

  it('document control table contains correct document_id and version', () => {
    const output = renderBRD(minimalFragment);
    expect(output).toContain('BRD-TEST-001');
    expect(output).toContain('1.0.0');
  });
});
