import { describe, expect, test } from 'vitest';
import { validateAgent } from '@shared/agent-file';
import { checkProposal } from '@shared/roles';
import { READY_TEAMS } from '../../src/main/services/teams';
import { TEMPLATE_TEAMS } from '../../src/main/services/team-templates';

const everyone = READY_TEAMS.flatMap((t) => t.agents);

test('every id is unique across all ready teams, since the catalog is one flat folder', () => {
  expect(new Set(everyone.map((a) => a.id)).size).toBe(everyone.length);
  expect(new Set(READY_TEAMS.map((t) => t.id)).size).toBe(READY_TEAMS.length);
});

test('the template teams cover areas beyond engineering', () => {
  expect(TEMPLATE_TEAMS.map((t) => t.id)).toEqual(['marketing', 'business-strategy', 'sales-customers', 'operations', 'finance', 'people-hiring', 'editorial', 'legal-compliance']);
});

describe.each(TEMPLATE_TEAMS)('$name', (team) => {
  const get = (id: string) => team.agents.find((a) => a.id === id);

  test('valid profiles with alias, role and distinct faces, in English with hyphens only', () => {
    for (const a of team.agents) {
      expect(validateAgent(a), a.id).toMatchObject({ ok: true });
      expect(a.name).toBe(`${a.alias} - ${a.role}`);
      expect(`${a.description}\n${a.prompt}`, a.id).not.toContain('\u2014');
    }
    expect(new Set(team.agents.map((a) => a.avatar)).size).toBe(team.agents.length);
  });

  test('the lead reports to the human, everyone else to the lead, and the human is never an agent', () => {
    const [lead, ...rest] = team.agents;
    expect(lead.description).toMatch(/Reports to @head_of_\w+\.$/);
    const head = /@(head_of_\w+)\.$/.exec(lead.description)![1];
    expect(get(head)).toBeUndefined();
    for (const a of rest) expect(a.description).toMatch(new RegExp(`Reports to @${lead.id}\.$`));
  });

  test('can run a whole thread by itself: a planner, builders, and reviewers who do not build', () => {
    const builders = team.agents.filter((a) => a.permissions === 'build').map((a) => a.id);
    // one reviewer may do both reviews (Sales has a single deal desk reviewer)
    const reviewers = team.agents.filter((a) => /review (the quality (and risk )?of )?every build phase/i.test(a.description)).map((a) => a.id);
    expect(builders.length).toBeGreaterThanOrEqual(2);
    expect(reviewers.length).toBeGreaterThanOrEqual(1);
    expect(reviewers.some((id) => builders.includes(id))).toBe(false);
    const roles = { planner: team.agents[0].id, builders: builders.slice(0, 2), codeReview: reviewers[0], securityReview: reviewers[reviewers.length - 1] };
    const picks = [...new Set([roles.planner, ...roles.builders, roles.codeReview, roles.securityReview])].map((agent) => ({ agent, reason: 'r' }));
    expect(checkProposal({ kind: 'team', picks, leftOut: '', difficulty: 'hard', roles }, get)).toBeUndefined();
  });
});
