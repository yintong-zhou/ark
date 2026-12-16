import { expect, test } from 'vitest';
import type { ExecutionState, RequirementInput, Thread } from '@shared/thread';
import { newExecution, updateExecution } from '../../src/main/services/threads/evidence';
import {
  beginAction, chooseFocus, endAction, ExecutionBlocked, executionContext,
  interruptExecution, orderedChecks, phaseRequirements, type Action,
} from '../../src/main/services/threads/execution';

const csv: RequirementInput = {
  id: 'csv', title: 'CSV', expected: 'CSV tests pass', phase: 1, priority: 1, dependsOn: [], proof: 'check', check: 'test',
};
const build = { ...csv, id: 'build', priority: 2, check: 'build' };
const develop: Action = { kind: 'develop', strategy: 'apply filters', requirements: ['csv'] };
const phase = { title: 'P', text: 'T', builder: 'dev', step: 'develop' as const, rounds: 0, notes: 0, open: 0, base: 'v1' };
const thread = (requirements: RequirementInput[] = [csv, build]): Thread => ({
  id: 't', projectId: 'p', title: 'Thread', createdAt: 0, phase: 'build', status: 'running',
  team: ['dev', 'rev'], roles: { builders: ['dev'], codeReview: 'rev' },
  agentTurns: 0, retried: false, summarizing: false, cursors: {}, handoffs: {},
  build: {
    worktree: 'w', branch: 'b', plan: 'p', current: 0, phases: [{ ...phase }, { ...phase }],
    execution: newExecution(requirements, 2, 1, 5),
  },
});
const execution = (t: Thread): ExecutionState => t.build!.execution!;

test('focus follows priority and respects blocked dependencies, manual checks and phase boundaries', () => {
  const manual = { ...csv, id: 'manual', proof: 'manual' as const, check: undefined, priority: 3 };
  const future = { ...csv, id: 'future', phase: 2, priority: 4 };
  const all = thread([csv, build, manual, future]);
  expect(phaseRequirements(all).map((r) => r.id)).toEqual(['csv', 'build', 'manual']);
  expect(chooseFocus(all, 'develop')?.id).toBe('build');
  expect(chooseFocus(thread([csv, { ...build, dependsOn: ['csv'] }]), 'develop')?.id).toBe('csv');
  expect(chooseFocus(updateExecution(all, { uncertainWrite: true }), 'develop')).toBeUndefined();
  expect(chooseFocus(updateExecution(all, { requestSeq: 6 }), 'develop')).toBeUndefined();
});

test('required checks run in priority order, retaining the remaining repository checks and the original array', () => {
  const checks = ['typecheck', 'lint', 'test', 'build'];
  expect(orderedChecks(thread(), checks)).toEqual(['build', 'test', 'typecheck', 'lint']);
  expect(checks).toEqual(['typecheck', 'lint', 'test', 'build']);
});

test('attempt and shared step are recorded together before dispatch, with only the target in progress', () => {
  const original = thread();
  const running = beginAction(original, develop);
  expect(execution(original)).toMatchObject({ originalSeq: 1, alignedSeq: 5, attempts: [], budget: { used: 0 } });
  expect(execution(running)).toMatchObject({
    budget: { used: 1, limit: 40 },
    attempts: [{ ...develop, phase: 1, outcome: 'running', key: expect.any(String) }],
    requirements: [{ id: 'csv', status: 'in_progress' }, { id: 'build', status: 'pending' }],
  });
  const finished = endAction(running, 'succeeded');
  expect(endAction(finished, 'failed')).toBe(finished);
  expect(execution(finished).attempts[0]).toMatchObject({ outcome: 'succeeded', endedAt: expect.any(Number) });
  expect(execution(finished).requirements[0].status).toBe('in_progress');
  expect(() => beginAction(finished, develop, 'another-model')).toThrow(ExecutionBlocked);
  expect(execution(beginAction(updateExecution(finished, { revision: 'v2' }), develop)).budget.used).toBe(2);
});

test('denial and an exhausted step or monetary budget prevent dispatch without appending an attempt', () => {
  const t = thread();
  const budget = execution(t).budget;
  const denied = updateExecution(t, { denied: ['refused'] });
  expect(() => beginAction(denied, { ...develop, key: 'refused' })).toThrow(/denied/);
  expect(() => beginAction(updateExecution(t, { budget: { ...budget, used: budget.limit } }), develop)).toThrow(/Step limit/);
  expect(() => beginAction(updateExecution(t, { budget: { ...budget, maxUsd: 1 } }), develop, 'unknown')).toThrow(/price/);
  expect(execution(t).attempts).toEqual([]);
});

test('delegate outcomes retain the result sequence and share the builder budget', () => {
  const t = updateExecution(endAction(beginAction(thread(), develop), 'succeeded'), {
    delegations: [{ mode: 'consult', from: 'dev', to: 'rev', requirements: ['csv'], status: 'pending', task: 'Check the filter' }],
  });
  const running = beginAction(t, { kind: 'delegate', strategy: 'inspect filter', requirements: ['csv'] });
  const finished = execution(endAction(running, 'succeeded', undefined, 23));
  expect(finished.budget.used).toBe(2);
  expect(finished.delegations[0]).toMatchObject({ status: 'done', resultSeq: 23 });
  expect(execution(endAction(running, 'failed')).delegations[0].status).toBe('failed');
});

test('context preserves failed strategies and denials without copying command output', () => {
  const t = updateExecution(thread(), { denied: ['refused'] });
  const failed = execution(endAction(beginAction(t, develop), 'failed', 'test failed using private-value'));
  expect(failed.attempts[0].cause).toMatch(/^check:/);
  expect(JSON.stringify(failed)).not.toContain('private-value');
  const context = executionContext(failed);
  expect(context).toContain('39');
  expect(context).toContain('apply filters: failed (check)');
  expect(context).toMatch(/denied/);
  expect(context).not.toContain(failed.attempts[0].cause);
});

test('restart records interrupted reads but requires reconciliation before any more development after a write', () => {
  const review: Action = { kind: 'review', strategy: 'read diff' };
  const stopped = interruptExecution(beginAction(thread(), review));
  expect(execution(stopped)).toMatchObject({ outcome: 'blocked', uncertainWrite: false, attempts: [{ outcome: 'interrupted' }] });
  const uncertain = interruptExecution(beginAction(thread(), develop));
  expect(execution(uncertain)).toMatchObject({ outcome: 'blocked', uncertainWrite: true, attempts: [{ outcome: 'uncertain' }] });
  expect(interruptExecution(uncertain)).toBe(uncertain);
  expect(() => beginAction(uncertain, { ...develop, strategy: 'different write' })).toThrow(ExecutionBlocked);
  const interruptedRead = interruptExecution(beginAction(uncertain, review));
  expect(execution(interruptedRead).uncertainWrite).toBe(true);
});

test('legacy threads remain usable without an execution state', () => {
  const t = thread();
  const legacy = { ...t, build: { ...t.build!, execution: undefined } };
  expect(beginAction(legacy, develop)).toBe(legacy);
  expect(endAction(legacy, 'failed')).toBe(legacy);
  expect(interruptExecution(legacy)).toBe(legacy);
  expect(orderedChecks(legacy, ['lint', 'build'])).toEqual(['lint', 'build']);
});
