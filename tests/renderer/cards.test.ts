import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { LimitCard, PhaseCard, PlanCard } from '../../src/renderer/components/Cards';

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
