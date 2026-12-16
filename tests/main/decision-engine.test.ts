import { expect, test } from 'vitest';
import type { Attempt, ExecutionState, Requirement } from '@shared/execution';
import { selectAction, type Candidate } from '../../src/main/services/threads/decision-engine';
import { initialBudget, spendStep } from '../../src/main/services/threads/execution-budget';
import { newExecution } from '../../src/main/services/threads/evidence';

const requirement = (id: string, priority = 1): Requirement => ({
  id, title: id, phase: 1, proof: 'check', expected: 'passes', priority, status: 'pending', dependsOn: [],
});
const csv = requirement('csv');
const build = requirement('build', 2);
const verified: Requirement = { ...csv, status: 'verified', evidence: { source: 'check', detail: 'test', revision: 'v1', at: 1 } };
const state = (patch: Partial<ExecutionState> = {}): ExecutionState => ({ ...newExecution([csv, build], 1, 1, 1), ...patch });
const action = (id: string, patch: Partial<Candidate> = {}): Candidate => ({
  id, key: id, requirements: [id], authorized: true, ready: true, uncertain: false, cost: 1, risk: 0, direct: true, ...patch,
});
const failed = (key: string): Attempt => ({
  key, kind: 'verify', requirements: ['csv'], phase: 1, strategy: 'test', at: 1, outcome: 'failed',
});

test('CSV recovery - verify CSV while the higher-priority build is unavailable, then resume the build', () => {
  const current = state({ budget: { limit: 4, used: 0, maxUsd: 4, spentUsd: 0 } });
  const testCsv = action('testCSV', { requirements: ['csv'], key: 'csv-v1' });
  const pending = action('build', { key: 'build-v1', ready: false });
  expect(selectAction(current, [testCsv, pending], { retryAt: 5000 })).toEqual({ kind: 'execute', id: 'testCSV' });
  expect(selectAction(current, [testCsv, { ...pending, ready: true }])).toEqual({ kind: 'execute', id: 'build' });
  const after = { ...current, requirements: [verified, build], budget: spendStep(current.budget) };
  expect(selectAction(after, [testCsv, pending], { retryAt: 5000 })).toEqual({ kind: 'wait', retryAt: 5000 });
  expect(current.budget.used).toBe(0);
});

test('stop and realignment precede work - missing or superseded requirements cannot imply completion', () => {
  const changed = state({ requestSeq: 2 });
  expect(selectAction(changed, [action('csv')], { stop: true }).kind).toBe('stop');
  expect(selectAction(changed, [action('csv')]).kind).toBe('realign');
  expect(selectAction(state({ outcome: 'cancelled' }), [action('csv')]).kind).toBe('stop');
  expect(selectAction(state({ requirements: [] }), []).kind).toBe('define');
  expect(selectAction(state({ requirements: [{ ...csv, status: 'superseded' }] }), []).kind).toBe('define');
  expect(selectAction(state({ requirements: [{ ...verified, evidence: undefined }] }), []).kind).toBe('partial');
  const exhausted = state({ budget: initialBudget(0) });
  expect(selectAction(exhausted, [action('csv')], { question: 'Continue?' }).kind).toBe('partial');
  expect(selectAction({ ...exhausted, requirements: [verified] }, []).kind).toBe('complete');
});

test('only ready dependencies with evidence unlock a requirement', () => {
  const dependent = { ...build, dependsOn: ['csv'] };
  const actions = [action('build'), action('csv')];
  expect(selectAction(state({ requirements: [csv, dependent] }), actions)).toEqual({ kind: 'execute', id: 'csv' });
  expect(selectAction(state({ requirements: [verified, dependent] }), actions)).toEqual({ kind: 'execute', id: 'build' });
});

test('eligibility precedes ranking, including declined effects, attempted keys and uncertain writes', () => {
  const current = state({ attempts: [failed('tried')], denied: ['push'], budget: initialBudget(1, 1) });
  const attempts = [
    { authorized: false }, { ready: false }, { uncertain: true }, { uncertain: undefined }, { effect: 'push' },
    { key: 'tried' }, { key: 'push' }, { cost: -1 }, { cost: 2 }, { risk: NaN }, { model: 'unknown' },
    { requirements: ['unrelated'] },
  ].map((patch, index) => action(String(index), { requirements: ['build'], ...patch }));
  expect(selectAction(current, [...attempts, action('csv')])).toEqual({ kind: 'execute', id: 'csv' });
  expect(selectAction(current, [action('build', { model: 'unknown' })])).toMatchObject({ kind: 'partial', reason: expect.stringMatching(/price/) });
});

test('rank priority, unique coverage, direct evidence, risk, cost and finally stable order', () => {
  const current = state({ requirements: [csv, requirement('filter'), build] });
  const options = [
    action('csv', { requirements: ['csv', 'filter'] }),
    action('build', { requirements: ['build', 'build', 'build'] }),
    action('broader', { requirements: ['build', 'filter'], direct: false }),
    action('proof', { requirements: ['build', 'filter'], risk: 2 }),
    action('safer', { requirements: ['build', 'filter'], risk: 1, cost: 2 }),
    action('cheaper', { requirements: ['build', 'filter'], risk: 1 }),
  ];
  for (const [index, item] of options.entries()) {
    expect(selectAction(current, options.slice(0, index + 1))).toEqual({ kind: 'execute', id: item.id });
  }
  expect(selectAction(current, [action('csv'), action('filter')])).toEqual({ kind: 'execute', id: 'csv' });
});

test('one replan per cause and evidence set - a pending question stays pending while independent work runs', () => {
  const reformulate = { cause: 'test failed after 20ms', evidence: 'format ok' };
  const options = { reformulate, question: 'Which delimiter?' };
  const first = selectAction(state(), [], options);
  expect(first.kind).toBe('replan');
  if (first.kind !== 'replan') throw new Error('Expected replan');
  const after = state({ attempts: [{ ...failed(first.key), kind: 'replan' }], budget: spendStep(initialBudget(1)) });
  expect(selectAction(after, [], { ...options, reformulate: { ...reformulate, cause: 'Test failed after 36ms' } }))
    .toEqual({ kind: 'ask', question: options.question });
  expect(selectAction(after, [], { reformulate: { ...reformulate, evidence: 'hidden row exported' } }).kind).toBe('replan');
  const asked = { ...after, pendingQuestion: 5 };
  expect(selectAction(asked, [], options)).toEqual({ kind: 'wait' });
  expect(selectAction(asked, [action('build')], options)).toEqual({ kind: 'execute', id: 'build' });
});
