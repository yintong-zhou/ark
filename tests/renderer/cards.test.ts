import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { LimitCard, PhaseCard, PlanCard } from '../../src/renderer/components/Cards';
import { ExecutionPanel } from '../../src/renderer/components/ExecutionPanel';
import type { Thread } from '../../src/shared/thread';

const name = (id: string) => ({ dev: 'Forge', ui: 'Gon', rev: 'Orion' })[id] ?? id;

test('lowering a builder mode invalidates a previously suggested Codex model on the limit card', () => {
  const html = renderToStaticMarkup(createElement(LimitCard, {
    name: 'Forge', pending: true, busy: false, allowCodex: false,
    m: {
      kind: 'limit', seq: 1, at: 1, agent: 'dev', engine: 'claude', engines: ['claude', 'codex'],
      detail: 'Limit reached', file: 'resume.md', prompt: 'Continue',
      suggestion: { engine: 'codex', model: 'gpt-6', effort: 'high' },
    },
    onContinue: () => {}, onWait: () => {}, onOpen: () => {},
  }));
  expect(html).toContain('only in Full access');
  expect(html).not.toContain('gpt-6');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^]*?Continue with model/);
});

const plan = '## Phase 1: API (@dev)\na\n## Phase 2: UI (@ui)\nb\n## Phase 3: Docs\nc';

test('the plan card says who builds each phase and who reviews', () => {
  const html = renderToStaticMarkup(createElement(PlanCard, { text: plan, active: true, pending: false, start: () => {}, name, roles: { builders: ['dev', 'ui'], codeReview: 'rev' } }));
  expect(html).toContain('Builds: Phase 1 - Forge, Phase 2 - Gon, Phase 3 - Forge');
  expect(html).toContain('Code review: Orion');
  expect(html).toContain('Security review: none');
  expect(html).toContain('Start build');
});

test('the plan card shows each phase size before the build starts', () => {
  const sized = '## Phase 1: Copy [minor] (@dev)\na\n## Phase 2: Auth (@ui) [major]\nb\n## Phase 3: Docs\nc';
  const html = renderToStaticMarkup(createElement(PlanCard, { text: sized, active: true, pending: false, start: () => {}, name, roles: { builders: ['dev', 'ui'] } }));
  expect(html).toContain('Builds: Phase 1 - Forge (minor: lighter model), Phase 2 - Gon (major: strongest model), Phase 3 - Forge');
});

test('the phase card names the builder and marks a review that will not run', () => {
  const phase = { title: 'API', text: '', step: 'develop' as const, rounds: 0, notes: 0, open: 0 };
  const html = renderToStaticMarkup(createElement(PhaseCard, { phase, index: 0, total: 1, builder: 'Forge', reviews: { code: true, security: false } }));
  // the pipeline reads as columns: a label over its value
  const column = (label: string) => new RegExp(`${label}<\\/span><span[^>]*>([^<]*)<`).exec(html)?.[1];
  expect(column('development')).toBe('Forge');
  expect(column('security')).toBe('Skipped');
  expect(column('review')).not.toBe('Skipped');
});

test('plan requirements and optional cost limit are visible before approval', () => {
  const html = renderToStaticMarkup(createElement(PlanCard, { text: plan, active: true, pending: false, start: () => {}, name, ask: true,
    requirements: [{ id: 'a', title: 'Build works', phase: 1, priority: 1, dependsOn: [], expected: 'build passes', proof: 'check', check: 'build' }] }));
  expect(html).toContain('Build cost limit (USD)');
  expect(html).toContain('Expected (check): build passes');
});

test('execution controls appear only for a resting build and manual blocked requirements', () => {
  const execution = { version: 1, requestSeq: 1, alignedSeq: 1, outcome: 'blocked', denied: [], delegations: [], attempts: [], revision: 'rev', reviewedRevision: 'rev',
    budget: { limit: 20, used: 20, spentUsd: 1 },
    requirements: [{ id: 'a', title: 'Visual check', phase: 1, priority: 1, dependsOn: [], expected: 'looks right', proof: 'manual', status: 'blocked' },
      { id: 'b', title: 'Build check', phase: 1, priority: 1, dependsOn: [], expected: 'passes', proof: 'check', status: 'blocked' }] };
  const thread = { phase: 'build', status: 'waiting', build: { execution } } as unknown as Thread;
  const render = (t: Thread) => renderToStaticMarkup(createElement(ExecutionPanel, { thread: t, pending: false, action: () => {} }));
  const html = render(thread);
  expect(html).toContain('0/2 verified');
  expect(html.match(/Confirm requirement/g)).toHaveLength(1);
  expect(html).toContain('Extend budget +20');
  expect(html).toContain('Resume blocked work');
  expect(render({ ...thread, status: 'running' })).not.toContain('Confirm requirement');
  expect(render({ ...thread, status: 'error' })).toContain('Confirm requirement');
  expect(render({ ...thread, build: { ...thread.build!, execution: { ...thread.build!.execution!, reviewedRevision: 'old' } } })).not.toContain('Confirm requirement');
  expect(render({ ...thread, build: { ...thread.build!, execution: { ...thread.build!.execution!, revision: undefined, reviewedRevision: undefined } } })).not.toContain('Confirm requirement');
  const alreadyProven = { ...thread.build!.execution!, requirements: thread.build!.execution!.requirements.map((r) => r.id === 'a' ? { ...r, evidence: { source: 'user' as const, detail: 'done', revision: 'rev', at: 1 } } : r) };
  expect(render({ ...thread, build: { ...thread.build!, execution: alreadyProven } })).not.toContain('Confirm requirement');
  expect(render({ ...thread, phase: 'done' })).not.toContain('Cancel build');
  expect(render({ ...thread, phase: 'planning' })).toBe('');
  const limited = render({ ...thread, limitCard: 1 });
  expect(limited).not.toContain('Confirm requirement');
  expect(limited).not.toContain('Resume blocked work');
  expect(limited).toContain('Cancel build');
  const question = render({ ...thread, build: { ...thread.build!, execution: { ...thread.build!.execution!, pendingQuestion: 1 } } });
  expect(question).not.toContain('Extend budget +20');
  expect(question).toContain('Cancel build');
  const uncertain = render({ ...thread, build: { ...thread.build!, execution: { ...thread.build!.execution!, uncertainWrite: true } } });
  expect(uncertain).toContain('I checked the effects - resume');
  expect(render({ ...thread, build: undefined })).toBe('');
});

test('execution shows priorities and delegation status without raw causes or an empty verification count', () => {
  const thread = { phase: 'build', status: 'idle', build: { execution: { version: 1, outcome: 'blocked', budget: { limit: 20, used: 1, spentUsd: 0 },
    requirements: [], delegations: [{ mode: 'consult', from: 'lead', to: 'expert', task: 'Inspect', status: 'pending', requirements: [] }],
    attempts: [{ key: 'a', kind: 'diagnose', strategy: 'inspect', outcome: 'failed', cause: 'error:secret-hash' }] } } } as unknown as Thread;
  const render = (t: Thread) => renderToStaticMarkup(createElement(ExecutionPanel, { thread: t, pending: false, action: () => {} }));
  const html = render(thread);
  expect(html).not.toContain('0/0 verified');
  expect(html).not.toContain('secret-hash');
  expect(html).toContain('consult: lead to expert - pending - Inspect');
  const withRequirement = { ...thread, build: { ...thread.build!, execution: { ...thread.build!.execution!, requirements: [{ id: 'a', title: 'A', phase: 1, priority: 3, dependsOn: [], expected: 'proof', proof: 'manual' as const, status: 'pending' as const }] } } };
  expect(render(withRequirement)).toContain('Priority 3');
});

test('a skipped check is shown without a passed check mark', () => {
  const phase = { title: 'API', text: '', step: 'done' as const, rounds: 0, notes: 0, open: 0, checkResults: [{ script: 'build', outcome: 'skipped' as const }] };
  const html = renderToStaticMarkup(createElement(PhaseCard, { phase, index: 0, total: 1, reviews: { code: false, security: false } }));
  expect(html).toContain('build: skipped');
  expect(html).toMatch(/checks<\/span><span[^>]*>build: skipped/);
});
