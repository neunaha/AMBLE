// render.ts — pure function, no filesystem access, no LLM calls

import type { BRDFragment } from './schema.js';

const TBD = '*TBD — fill in this section.*';

function tbd(s: string): string {
  return s.trim() ? s : TBD;
}

export function renderBRD(fragment: BRDFragment): string {
  const doc = fragment.document;
  const fs = fragment.freeform_sections;

  const parts: string[] = [];

  // Header
  parts.push(`<!-- Rendered from brd/${fragment.brd_name}/.amble/fragment.json — Source of truth = JSON. Round-trip parsing lands in v0.6. -->`);
  parts.push('');
  parts.push(`# Business Requirements Document: ${doc.title}`);
  parts.push('');
  parts.push(`> *${doc.title} — Business Requirements Document*`);
  parts.push(`>`);
  parts.push(`> **Document ID:** ${doc.document_id}`);
  parts.push(`> **Format:** AMBLE Universal BRD Format v1`);
  parts.push(`> **Note:** Scaffolded by \`amble brd init\` — open and fill in all TBD sections.`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §1 Document Control
  parts.push('## 1. Document Control');
  parts.push('');
  parts.push('| Field | Value |');
  parts.push('|---|---|');
  parts.push(`| **Title** | ${doc.title} |`);
  parts.push(`| **Document ID** | ${doc.document_id} |`);
  parts.push(`| **Version** | ${doc.version} |`);
  parts.push(`| **Status** | ${doc.status.charAt(0).toUpperCase() + doc.status.slice(1).replace('_', ' ')} |`);
  parts.push(`| **Author** | ${doc.author} |`);
  parts.push(`| **Date Created** | ${doc.date_created.split('T')[0]} |`);
  parts.push(`| **Last Updated** | ${doc.last_updated.split('T')[0]} |`);
  parts.push(`| **Accountable Approver** | ${tbd(fs.raci_accountable)} |`);
  parts.push(`| **Consulted Reviewers** | ${tbd(fs.raci_consulted)} |`);
  parts.push(`| **Informed Parties** | ${tbd(fs.raci_informed)} |`);
  parts.push(`| **Document Owner** | ${doc.author} |`);
  parts.push('');
  parts.push('**Change log:**');
  parts.push('');
  parts.push('| Version | Date | Author | Changes |');
  parts.push('|---|---|---|---|');
  if (doc.change_log.length > 0) {
    for (const entry of doc.change_log) {
      parts.push(`| ${entry.version} | ${entry.date.split('T')[0]} | ${entry.author} | ${entry.changes} |`);
    }
  } else {
    parts.push(`| ${doc.version} | ${doc.date_created.split('T')[0]} | ${doc.author} | Initial draft using AMBLE Universal BRD Format v1 |`);
  }
  parts.push('');
  parts.push('**Linked artifacts:**');
  parts.push('');
  if (doc.linked_artifacts.length > 0) {
    for (const artifact of doc.linked_artifacts) {
      parts.push(`- ${artifact}`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('---');
  parts.push('');

  // §2 Executive Summary
  parts.push('## 2. Executive Summary');
  parts.push('');
  parts.push(`**What we are building.** ${tbd(fs.executive_summary_what)}`);
  parts.push('');
  parts.push(`**Why now.** ${tbd(fs.executive_summary_why_now)}`);
  parts.push('');
  parts.push(`**Expected outcome.** ${tbd(fs.executive_summary_expected_outcome)}`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §3 Vision & Strategic Fit
  parts.push('## 3. Vision & Strategic Fit');
  parts.push('');
  parts.push(`**North Star statement:** *${tbd(fs.vision_north_star)}*`);
  parts.push('');
  parts.push(`**Strategic alignment.** ${tbd(fs.vision_strategic_alignment)}`);
  parts.push('');
  parts.push(`**Time horizon.** ${tbd(fs.vision_time_horizon)}`);
  parts.push('');
  parts.push(`**Relationship to existing initiatives.** ${tbd(fs.vision_existing_initiatives)}`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §4 Problem Definition
  parts.push('## 4. Problem Definition');
  parts.push('');
  parts.push('### 4.1 Problem statement');
  parts.push('');
  parts.push(tbd(fs.problem_statement));
  parts.push('');
  parts.push('### 4.2 Who experiences it');
  parts.push('');
  if (fs.problem_who_experiences.trim()) {
    parts.push(fs.problem_who_experiences);
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 4.3 Current state');
  parts.push('');
  parts.push(tbd(fs.problem_current_state));
  parts.push('');
  parts.push('### 4.4 Cost of inaction');
  parts.push('');
  parts.push(tbd(fs.problem_cost_of_inaction));
  parts.push('');
  parts.push('### 4.5 Evidence');
  parts.push('');
  parts.push(fs.problem_evidence.length ? fs.problem_evidence.map(e => `- ${e}`).join('\n') : TBD);
  parts.push('');
  parts.push('### 4.6 Jobs to be Done');
  parts.push('');
  parts.push(`- **Functional:** ${tbd(fs.problem_jtbd_functional)}`);
  parts.push(`- **Emotional:** ${tbd(fs.problem_jtbd_emotional)}`);
  parts.push(`- **Social:** ${tbd(fs.problem_jtbd_social)}`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §5 Stakeholders & Users
  parts.push('## 5. Stakeholders & Users');
  parts.push('');
  parts.push('### 5.1 Primary users');
  parts.push('');
  if (fs.primary_users.length > 0) {
    parts.push('| Persona | Description | Primary need |');
    parts.push('|---|---|---|');
    for (const u of fs.primary_users) {
      parts.push(`| **${u.persona}** | ${u.description} | ${u.primary_need} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 5.2 Secondary stakeholders');
  parts.push('');
  if (fs.secondary_stakeholders.length > 0) {
    parts.push('| Role | Interest | RACI on this BRD |');
    parts.push('|---|---|---|');
    for (const s of fs.secondary_stakeholders) {
      parts.push(`| ${s.role} | ${s.interest} | ${s.raci} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 5.3 RACI for this initiative');
  parts.push('');
  parts.push(`- **Responsible:** ${tbd(fs.raci_responsible)}`);
  parts.push(`- **Accountable:** ${tbd(fs.raci_accountable)}`);
  parts.push(`- **Consulted:** ${tbd(fs.raci_consulted)}`);
  parts.push(`- **Informed:** ${tbd(fs.raci_informed)}`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §6 Scope & Boundaries
  parts.push('## 6. Scope & Boundaries');
  parts.push('');
  parts.push('### 6.1 In scope');
  parts.push('');
  parts.push(fs.scope_in.length ? fs.scope_in.map(s => `- ${s}`).join('\n') : TBD);
  parts.push('');
  parts.push('### 6.2 Out of scope');
  parts.push('');
  parts.push(fs.scope_out.length ? fs.scope_out.map(s => `- **${s}**`).join('\n') : TBD);
  parts.push('');
  parts.push('### 6.3 Dependencies');
  parts.push('');
  if (fs.dependencies.length > 0) {
    parts.push('| Dependency | Owner | Type | Risk |');
    parts.push('|---|---|---|---|');
    for (const d of fs.dependencies) {
      parts.push(`| ${d.dependency} | ${d.owner} | ${d.type} | ${d.risk} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 6.4 Constraints');
  parts.push('');
  parts.push(`- **Technical:** ${tbd(fs.constraints_technical)}`);
  parts.push(`- **Architectural:** ${tbd(fs.constraints_architectural)}`);
  parts.push(`- **Regulatory:** ${tbd(fs.constraints_regulatory)}`);
  parts.push(`- **Timeline:** ${tbd(fs.constraints_timeline)}`);
  parts.push(`- **Budget:** ${tbd(fs.constraints_budget)}`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §7 Solution Overview
  parts.push('## 7. Solution Overview');
  parts.push('');
  parts.push('### 7.1 Solution narrative');
  parts.push('');
  parts.push(tbd(fs.solution_narrative));
  parts.push('');
  parts.push('### 7.2 Press release (forward-dated, as if shipped)');
  parts.push('');
  if (fs.press_release.trim()) {
    parts.push(`> ${fs.press_release}`);
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 7.3 Customer journey');
  parts.push('');
  if (fs.customer_journey.length > 0) {
    fs.customer_journey.forEach((step, i) => {
      parts.push(`${i + 1}. ${step}`);
    });
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 7.4 Key capabilities (grouped by user goal)');
  parts.push('');
  if (fs.key_capabilities.length > 0) {
    parts.push('| User goal | Capability |');
    parts.push('|---|---|');
    for (const kc of fs.key_capabilities) {
      parts.push(`| ${kc.user_goal} | ${kc.capability} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('---');
  parts.push('');

  // §8 Requirements
  parts.push('## 8. Requirements');
  parts.push('');
  parts.push('### 8.1 Functional requirements');
  parts.push('');
  if (fs.functional_requirements.length > 0) {
    parts.push('| ID | Statement | Priority | Acceptance Criterion (testable) | Source |');
    parts.push('|---|---|---|---|---|');
    for (const r of fs.functional_requirements) {
      parts.push(`| ${r.id} | ${r.statement} | ${r.priority} | ${r.ac} | ${r.source} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 8.2 Non-functional requirements');
  parts.push('');
  if (fs.non_functional_requirements.length > 0) {
    parts.push('| Category | Requirement |');
    parts.push('|---|---|');
    for (const nfr of fs.non_functional_requirements) {
      parts.push(`| **${nfr.category}** | ${nfr.requirement} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 8.3 Requirements Language Standards');
  parts.push('');
  parts.push('The following words have precise meanings in this document and in all AMBLE BRDs:');
  parts.push('');
  parts.push('- **shall** — mandatory requirement; binding; violation is a defect');
  parts.push('- **should** — strong recommendation; can be waived only with documented justification');
  parts.push('- **will** — future expectation; roadmap item, not currently required');
  parts.push('- **may** — optional; nice-to-have; absence is not a defect');
  parts.push('');
  parts.push('### 8.4 Deferred requirements (explicitly out of v1.0)');
  parts.push('');
  parts.push(fs.deferred_requirements.length ? fs.deferred_requirements.map(r => `- ${r}`).join('\n') : TBD);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §9 Success Metrics
  parts.push('## 9. Success Metrics');
  parts.push('');
  parts.push('### 9.1 Primary success metric');
  parts.push('');
  const pm = fs.primary_metric;
  if (pm.metric.trim()) {
    parts.push('| Field | Value |');
    parts.push('|---|---|');
    parts.push(`| **Metric** | ${pm.metric} |`);
    parts.push(`| **Baseline** | ${pm.baseline || TBD} |`);
    parts.push(`| **Target (v1.0)** | ${pm.target || TBD} |`);
    parts.push(`| **Measurement method** | ${pm.measurement_method || TBD} |`);
    parts.push(`| **Measurement frequency** | ${pm.measurement_frequency || TBD} |`);
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 9.2 Secondary metrics (guardrails)');
  parts.push('');
  if (fs.secondary_metrics.length > 0) {
    parts.push('| Metric | Baseline | Target | Alert threshold |');
    parts.push('|---|---|---|---|');
    for (const m of fs.secondary_metrics) {
      parts.push(`| ${m.metric} | ${m.baseline} | ${m.target} | ${m.alert_threshold} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 9.3 HEART framework mapping');
  parts.push('');
  const h = fs.heart_mapping;
  parts.push(`| HEART dimension | ${doc.title} metric |`);
  parts.push('|---|---|');
  parts.push(`| **Happiness** | ${h.happiness || 'Not measured in v1.0'} |`);
  parts.push(`| **Engagement** | ${h.engagement || 'Not measured in v1.0'} |`);
  parts.push(`| **Adoption** | ${h.adoption || 'Not measured in v1.0'} |`);
  parts.push(`| **Retention** | ${h.retention || 'Not measured in v1.0'} |`);
  parts.push(`| **Task Success** | ${h.task_success || 'Not measured in v1.0'} |`);
  parts.push('');
  parts.push('### 9.4 Counter-metrics (outcomes we do *not* want)');
  parts.push('');
  parts.push(fs.counter_metrics.length ? fs.counter_metrics.map(c => `- ${c}`).join('\n') : TBD);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §10 Risks & Assumptions
  parts.push('## 10. Risks, Assumptions & Mitigations');
  parts.push('');
  parts.push('### 10.1 Riskiest assumption (the "Golf")');
  parts.push('');
  parts.push(tbd(fs.riskiest_assumption));
  parts.push('');
  parts.push('### 10.2 Risk register');
  parts.push('');
  if (fs.risk_register.length > 0) {
    parts.push('| Risk | Likelihood | Impact | Mitigation | Owner |');
    parts.push('|---|---|---|---|---|');
    for (const r of fs.risk_register) {
      parts.push(`| ${r.risk} | ${r.likelihood} | ${r.impact} | ${r.mitigation} | ${r.owner} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 10.3 Assumption register');
  parts.push('');
  if (fs.assumption_register.length > 0) {
    parts.push('| Assumption | Confidence | Validation plan | Status |');
    parts.push('|---|---|---|---|');
    for (const a of fs.assumption_register) {
      parts.push(`| ${a.assumption} | ${a.confidence} | ${a.validation_plan} | ${a.status} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('---');
  parts.push('');

  // §11 Competitive Analysis
  parts.push('## 11. Competitive & Alternative Analysis');
  parts.push('');
  parts.push('### 11.1 How the world solves this today (including "do nothing")');
  parts.push('');
  parts.push(TBD);
  parts.push('');
  parts.push('### 11.2 Competitors / alternatives');
  parts.push('');
  if (fs.competitors.length > 0) {
    parts.push('| Solution | Approach | Strengths | Weaknesses |');
    parts.push('|---|---|---|---|');
    for (const c of fs.competitors) {
      parts.push(`| **${c.solution}** | ${c.approach} | ${c.strengths} | ${c.weaknesses} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 11.3 Differentiator');
  parts.push('');
  parts.push(tbd(fs.differentiator));
  parts.push('');
  parts.push('### 11.4 Why us / why now');
  parts.push('');
  parts.push(`- **Why us:** ${tbd(fs.why_us)}`);
  parts.push(`- **Why now:** ${tbd(fs.why_now)}`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §12 Research Evidence
  parts.push('## 12. Research Evidence');
  parts.push('');
  parts.push('### 12.1 Research conducted');
  parts.push('');
  parts.push(fs.research_conducted.length ? fs.research_conducted.map(r => `- ${r}`).join('\n') : TBD);
  parts.push('');
  parts.push('### 12.2 Key findings');
  parts.push('');
  parts.push(fs.key_findings.length ? fs.key_findings.map(f => `- ${f}`).join('\n') : TBD);
  parts.push('');
  parts.push('### 12.3 Customer quotes');
  parts.push('');
  if (fs.customer_quotes.length > 0) {
    for (const q of fs.customer_quotes) {
      parts.push(`> *"${q.quote}"* — ${q.attribution}`);
      parts.push('>');
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('---');
  parts.push('');

  // §13 Delivery Plan
  parts.push('## 13. Delivery Plan');
  parts.push('');
  parts.push('### 13.1 Phasing');
  parts.push('');
  if (fs.phasing.length > 0) {
    parts.push('| Version | Capabilities | Estimated effort |');
    parts.push('|---|---|---|');
    for (const p of fs.phasing) {
      parts.push(`| **${p.version}** | ${p.capabilities} | ${p.effort} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 13.2 Rollout strategy');
  parts.push('');
  parts.push(tbd(fs.rollout_strategy));
  parts.push('');
  parts.push('### 13.3 Testing & validation approach');
  parts.push('');
  parts.push(fs.testing_approach.length ? fs.testing_approach.map(t => `- ${t}`).join('\n') : TBD);
  parts.push('');
  parts.push('### 13.4 Effort estimate');
  parts.push('');
  if (fs.effort_estimate.length > 0) {
    parts.push('| Initiative | Person-days | Notes |');
    parts.push('|---|---|---|');
    for (const e of fs.effort_estimate) {
      parts.push(`| ${e.initiative} | ${e.person_days} | ${e.notes} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('### 13.5 Budget');
  parts.push('');
  const b = fs.budget;
  parts.push(`- **People:** ${tbd(b.people)}`);
  parts.push(`- **External costs:** ${tbd(b.external_costs)}`);
  parts.push(`- **Tools:** ${tbd(b.tools)}`);
  parts.push(`- **Cost of delay:** ${tbd(b.cost_of_delay)}`);
  parts.push('');
  parts.push('---');
  parts.push('');

  // §14 Decisions Log
  parts.push('## 14. Decisions Log');
  parts.push('');
  if (fs.decisions_log.length > 0) {
    parts.push('| Decision | Rationale | When | Reversibility |');
    parts.push('|---|---|---|---|');
    for (const d of fs.decisions_log) {
      parts.push(`| **${d.decision}** | ${d.rationale} | ${d.when} | ${d.reversibility} |`);
    }
  } else {
    parts.push(TBD);
  }
  parts.push('');
  parts.push('---');
  parts.push('');

  // §15 Glossary
  parts.push('## 15. Glossary');
  parts.push('');
  if (fs.glossary.length > 0) {
    const sorted = [...fs.glossary].sort((a, b) => a.term.localeCompare(b.term));
    for (const entry of sorted) {
      parts.push(`**${entry.term}** — ${entry.definition}`);
      parts.push('');
    }
  } else {
    parts.push(TBD);
  }
  parts.push('---');
  parts.push('');

  // §16 Appendices
  parts.push('## 16. Appendices');
  parts.push('');
  parts.push('### Appendix A: Linked artifacts');
  parts.push('');
  parts.push(fs.appendix_linked_artifacts.length ? fs.appendix_linked_artifacts.map(a => `- ${a}`).join('\n') : TBD);
  parts.push('');
  parts.push('### Appendix B: Reference frameworks');
  parts.push('');
  if (fs.appendix_reference_frameworks.length > 0) {
    for (const rf of fs.appendix_reference_frameworks) {
      parts.push(`- ${rf}`);
    }
  } else {
    parts.push('- IEEE 830 — Software Requirements Specifications standard');
    parts.push('- ISO/IEC 25010 — Software product quality model');
  }
  parts.push('');
  parts.push('### Appendix C: Graph schema preview');
  parts.push('');
  if (fs.appendix_graph_schema_preview.trim()) {
    parts.push(fs.appendix_graph_schema_preview);
  } else {
    parts.push('Node types this BRD uses: `BRDDocument` (structured), plus freeform sections for MVP.');
    parts.push('');
    parts.push('Full schema specification: `early-documentation/AMBLE-BRD-Layer-Implementation-Spec.md`');
  }
  parts.push('');
  parts.push('---');
  parts.push('');

  // Footer
  parts.push(`*End of ${doc.document_id} v${doc.version}*`);
  parts.push('');
  parts.push(`*Document version: ${doc.version} | Created: ${doc.date_created.split('T')[0]} | Author: ${doc.author}*`);

  return parts.join('\n');
}
