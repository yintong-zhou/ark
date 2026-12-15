import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Thread, ThreadMessage } from '@shared/thread';
import { TeamPanel } from '../../src/renderer/components/TeamPanel';
import { CostPanel } from '../../src/renderer/components/CostPanel';

const turn = (seq: number, model: string, tokens: { input: number; cached: number; output: number }) =>
  ({ kind: 'agent', seq, at: 0, agent: 'a', text: '', model, tokens }) as unknown as ThreadMessage;

test('Thread cost labels a list-price estimate as an estimate and says when one is unavailable', () => {
  const thread = { phase: 'build', team: [], status: 'running' } as unknown as Thread;
  const messages = [
    // gpt-6.1-terra: 0.5M plain x $1 + 1.5M cached x $0.05 + 40k out x $5 = $0.775
    turn(1, 'gpt-6.1-terra', { input: 2_000_000, cached: 1_500_000, output: 40_000 }),
    turn(2, 'claude-haiku-5-5', { input: 10, cached: 0, output: 1 }),
  ];
  const html = renderToStaticMarkup(createElement(CostPanel, { thread, messages, agents: [] }));
  expect(html).toContain('≈ $0.78');
  expect(html).toContain('Estimated at API list prices. haiku 5.5 has no estimate.');
  expect(html).toContain('API estimate unavailable');
  expect(html).toContain('2M in · 1.5M cache · 40K out');
  // the list-price caveat sits behind an info button; its text renders only when opened
  expect(html).toContain('aria-label="About Thread cost"');
  expect(html).not.toContain('Estimated at standard public API list prices as of');
  expect(html).not.toMatch(/at least|lower bound|no public api price/i);
});

test('a thread with a build shows each phase with its size, cost and rounds', () => {
  const thread = {
    phase: 'build', team: [], status: 'running',
    build: { worktree: 'w', branch: 'b', plan: 'p', current: 0, phases: [{ title: 'Fix copy', text: '', size: 'minor', step: 'develop', rounds: 1, notes: 2, open: 0, failedChecks: 1, builder: 'dev' }] },
  } as unknown as Thread;
  const messages = [{ kind: 'phase', seq: 1, at: 0, index: 0 } as ThreadMessage, turn(2, 'claude-sonnet-5-5', { input: 1000, cached: 0, output: 100 })];
  const html = renderToStaticMarkup(createElement(CostPanel, { thread, messages, agents: [{ id: 'dev', name: 'Rune - Backend dev' } as never] }));
  expect(html).toContain('Quality per task');
  expect(html).toMatch(/>01<\/span>.*Fix copy/);
  expect(html).toContain('minor · Rune · 1.1K tok');
  expect(html).toContain('sent back 1 · 2 findings');
  expect(html).toContain('1 check failed');
  expect(html).toContain('was sized minor but was sent back 1 time');
});

test('the usage limits show how far each window moved during the thread, the earlier share apart from the increase', () => {
  const thread = { phase: 'build', team: [], status: 'running', windows: { codex: { fiveHour: { from: 0, to: 33, resetsAt: 0 }, weekly: { from: 58, to: 65, resetsAt: 0 } } } } as unknown as Thread;
  const html = renderToStaticMarkup(createElement(CostPanel, { thread, messages: [], agents: [] }));
  expect(html).toContain('Codex limits');
  expect(html).toContain('width:58%');
  expect(html).toContain('width:7%');
  expect(html).not.toContain('Claude limits');
  expect(html).toContain('Including your other sessions.');
});

// One row of the panel, by the agent's id shown as its name.
const rowOf = (html: string, id: string) => html.split('<li ').find((r) => r.includes(`>${id}<`)) ?? '';
const spoke = (seq: number, agent: string) => ({ seq, at: seq, kind: 'agent', agent, text: 'ok', model: '', tokens: { input: 0, cached: 0, output: 0 } }) as unknown as ThreadMessage;
const said = (seq: number) => ({ seq, at: seq, kind: 'user', text: 'go' }) as ThreadMessage;
const team = (over: Partial<Thread> = {}) =>
  ({ id: 't', phase: 'planning', status: 'running', team: ['project-manager', 'seo', 'cr', 'sec'], ...over }) as unknown as Thread;

test('every team member shows working, your turn, done or standby', () => {
  const thread = team({ speaking: 'seo', waitingOn: 'cr' });
  const html = renderToStaticMarkup(createElement(TeamPanel, { thread, messages: [said(1), spoke(2, 'project-manager')], agents: [], activity: { agent: 'seo', action: 'reading', since: 0 } }));
  expect(rowOf(html, 'project-manager')).toContain('done');
  expect(rowOf(html, 'seo')).toContain('working');
  expect(rowOf(html, 'cr')).toContain('your turn');
  expect(rowOf(html, 'sec')).toContain('standby');
});

test('each agent shows its effective mode with inherited and limited preferences distinguished', () => {
  const thread = team({ permissionMode: 'auto', agentPermissionModes: { seo: 'ask', cr: 'full' } });
  const html = renderToStaticMarkup(createElement(TeamPanel, { thread, messages: [], agents: [] }));
  expect(rowOf(html, 'seo')).toContain('Permissions for seo: Ask for approval');
  expect(rowOf(html, 'cr')).toContain('Approve for me · Limited by thread');
  expect(rowOf(html, 'sec')).toContain('Approve for me · Inherited');
});

test('a working agent shows its action and task under its name, the others do not', () => {
  const thread = team({ speaking: 'seo' });
  const html = renderToStaticMarkup(createElement(TeamPanel, { thread, messages: [], agents: [], activity: { agent: 'seo', action: 'reading', since: 0 } }));
  expect(rowOf(html, 'seo')).toContain('Reading files');
  expect(rowOf(html, 'seo')).toContain('Planning');
  expect(rowOf(html, 'cr')).not.toContain('Reading files');
});

test('a team row shows alias and role apart, input tokens against the biggest, and LIVE for the agent at work', () => {
  const thread = team({ speaking: 'seo' });
  const msg = (seq: number, agent: string, input: number) => ({ seq, at: seq, kind: 'agent', agent, text: 'ok', model: 'gpt-6.1-terra', tokens: { input, cached: 0, output: 0 } }) as unknown as ThreadMessage;
  const agents = [{ id: 'cr', name: 'Orion - Tech lead' }, { id: 'sec', name: 'Cipher', alias: 'Cipher', role: 'Security' }] as never;
  const html = renderToStaticMarkup(createElement(TeamPanel, { thread, messages: [msg(1, 'cr', 1_530_000), msg(2, 'sec', 765_000)], agents }));
  expect(html).toContain('Team · 4');
  expect(rowOf(html, 'Orion')).toContain(' · Tech lead');
  expect(rowOf(html, 'Orion')).toContain('1.53M');
  expect(rowOf(html, 'Orion')).toContain('width:100%');
  expect(rowOf(html, 'Cipher')).toContain(' · Security');
  expect(rowOf(html, 'Cipher')).toContain('width:50%');
  expect(rowOf(html, 'seo')).toContain('LIVE');
});
