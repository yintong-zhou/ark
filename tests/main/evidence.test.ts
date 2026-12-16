import { expect, test } from 'vitest';
import type { CheckRecord, Control, RequirementInput, Thread } from '@shared/thread';
import { afterChecks, afterManager, afterReview, finalProofGate } from '../../src/main/services/threads/build-rules';
import {
  alignRequirements, checkRecords, cleanRevision, confirmManual, missingProofs, newExecution, openRequirements,
  recordChecks, recordReview, updateExecution, weakenedRequirements,
} from '../../src/main/services/threads/evidence';
import { workspace } from '../../src/main/services/threads/workspace';

const build: RequirementInput = {
  id: 'build', title: 'Build', expected: 'Build passes', phase: 1, priority: 2, dependsOn: [], proof: 'check', check: 'build',
};
const csv: RequirementInput = {
  id: 'csv', title: 'CSV', expected: 'Filtered rows excluded', phase: 1, priority: 1, dependsOn: [], proof: 'review',
};
const manual: RequirementInput = { ...csv, id: 'manual', title: 'Confirm export', proof: 'manual', dependsOn: ['csv'] };
const passed: CheckRecord = { script: 'build', outcome: 'passed', revision: 'v1' };
const review: Extract<Control, { kind: 'review' }> = {
  kind: 'review', pass: true, findings: [], verified: [{ id: 'csv', detail: 'The filtered fixture excludes the hidden row.' }],
};
const thread = (requirements: RequirementInput[] = [build]): Thread => ({
  id: 't', projectId: 'p', title: 'Thread', createdAt: 0, phase: 'build', status: 'running',
  team: ['dev', 'rev', 'sec'], roles: { builders: ['dev'], codeReview: 'rev', securityReview: 'sec' },
  agentTurns: 0, retried: false, summarizing: false, cursors: {}, handoffs: {},
  build: {
    worktree: 'w', branch: 'b', plan: 'p', current: 0,
    phases: [{ title: 'P', text: 'T', builder: 'dev', step: 'develop', rounds: 0, notes: 0, open: 0 }],
    execution: newExecution(requirements, 1, 1, 5),
  },
});
const execution = (t: Thread) => t.build!.execution!;

test('check records distinguish missing results, skipped checks, denials, failures and interruptions', () => {
  const results = [
    { script: 'build', ok: true, tail: '' },
    { script: 'lint', ok: true, skipped: true as const, tail: 'missing tool' },
    { script: 'test', ok: false, tail: 'assertion failed' },
    { script: 'typecheck', ok: false, tail: 'timed out' },
  ];
  const records = checkRecords(['build', 'lint', 'test', 'typecheck', 'ruff check .'], results, false, 'v1');
  expect(records[0]).toEqual(passed);
  expect(records.map((r) => r.outcome)).toEqual(['passed', 'skipped', 'failed', 'interrupted', 'interrupted']);
  expect(checkRecords(['build'], [], true, 'v1')).toEqual([{ ...passed, outcome: 'denied' }]);
});

test('a reusable revision needs a commit and an unmodified worktree', async () => {
  const clean = { ...workspace, head: async () => 'v1', changes: async () => [] };
  expect(await cleanRevision(clean, 'w')).toBe('v1');
  expect(await cleanRevision({ ...clean, changes: async () => ['output.csv'] }, 'w')).toBeUndefined();
  expect(await cleanRevision({ ...clean, head: async () => undefined }, 'w')).toBeUndefined();
});

test('only an actual successful result on the current revision can satisfy an explicit build check', () => {
  const original = thread();
  const checked = recordChecks(original, [passed], 'v1', 42);
  expect(execution(original).requirements[0]).toMatchObject({ status: 'pending' });
  expect(execution(checked).requirements[0]).toMatchObject({
    status: 'verified', evidence: { source: 'check', detail: 'build', revision: 'v1', at: 42 },
  });
  for (const outcome of ['unavailable', 'failed', 'denied', 'interrupted', 'skipped'] as const) {
    const invalid = recordChecks(checked, [{ ...passed, outcome }], 'v1', 43);
    expect(execution(invalid).requirements[0]).toMatchObject({ status: 'blocked', evidence: undefined });
    expect(execution(invalid).requirements[0].blocker?.reason).toContain(outcome);
  }
  for (const revision of [undefined, 'v2']) {
    const stale = recordChecks(checked, [passed], revision, 44);
    expect(openRequirements(execution(stale))).toHaveLength(1);
  }
  expect(execution(recordChecks(checked, [], 'v1', 45)).requirements[0].blocker?.reason).toContain('unavailable');
});

test('a review must pass, identify specific evidence and come from someone other than the builder', () => {
  const checked = recordChecks(thread([csv, manual, build]), [], 'v1', 1);
  const all = { ...review, verified: [csv, manual, build].map(({ id }) => ({ id, detail: 'observed' })) };
  const self = recordReview(checked, 'dev', all, 3);
  const rejected = recordReview(checked, 'rev', { ...all, pass: false, findings: ['Fix CSV'] }, 4);
  const generic = recordReview(checked, 'rev', { ...review, verified: undefined }, 5);
  for (const t of [self, rejected, generic]) expect(openRequirements(execution(t))).toHaveLength(3);
  const attested = execution(recordReview(checked, 'rev', all, 6));
  expect(openRequirements(attested).map((r) => r.id)).toEqual(['manual', 'build']);
  expect(attested.requirements[0].evidence).toMatchObject({ source: 'review', seq: 6, revision: 'v1' });
});

test('dependent evidence waits for prerequisites and becomes stale with the revision', () => {
  const checked = recordChecks(thread([manual, csv]), [], 'v1', 1);
  const e = execution(checked);
  const requirements = confirmManual({ ...e, requirements: missingProofs(e) }, 'manual', 3);
  expect(requirements[0]).toMatchObject({ status: 'blocked', evidence: { source: 'user', seq: 3 } });
  const reviewed = recordReview(updateExecution(checked, { requirements }), 'rev', review, 4);
  expect(openRequirements(execution(reviewed))).toHaveLength(0);
  const stale = recordChecks(reviewed, [], 'v2', 5);
  expect(execution(stale).requirements.every((r) => r.status === 'pending' && !r.evidence)).toBe(true);
});

test('a manual confirmation cannot replace a check, preempt a request or apply without a pinned revision', () => {
  const e = execution(recordChecks(thread([manual, csv, build]), [], 'v1', 1));
  const blocked = { ...e, requirements: missingProofs(e) };
  expect(() => confirmManual(e, 'manual', 2)).toThrow();
  expect(() => confirmManual(blocked, 'build', 2)).toThrow();
  expect(() => confirmManual(blocked, 'csv', 2)).toThrow();
  expect(() => confirmManual({ ...blocked, revision: undefined }, 'manual', 2)).toThrow();
});

test('realignment preserves independent proofs and invalidates transitive dependents of a changed outcome', () => {
  const row = { ...build, id: 'row', dependsOn: ['manual'] };
  const checked = recordChecks(thread([row, manual, csv, build]), [passed], 'v1', 1);
  const reviewed = execution(recordReview(checked, 'rev', review, 2));
  const previous = { ...reviewed, requirements: confirmManual({ ...reviewed, requirements: missingProofs(reviewed) }, 'manual', 3) };
  expect(openRequirements(previous)).toHaveLength(0);
  const aligned = alignRequirements(previous, [row, manual, { ...csv, expected: 'Exclude blank rows too' }, { ...build, priority: 3 }]);
  expect(aligned.slice(0, 3).every((r) => r.status === 'pending' && !r.evidence)).toBe(true);
  expect(aligned[3]).toMatchObject({ status: 'verified', priority: 3, evidence: { revision: 'v1' } });
  const reduced = alignRequirements(previous, [build]);
  expect(reduced.slice(1).every((r) => r.status === 'superseded')).toBe(true);
  expect(openRequirements({ ...previous, requirements: reduced })).toHaveLength(0);
});

test('both review gates remain mandatory and an empty check run leaves the phase partial', () => {
  const code = afterChecks(recordChecks(thread(), [], 'v1', 1), []);
  expect(code.step).toEqual({ do: 'review', who: 'code' });
  const security = afterReview(code.thread, 'code', review);
  expect(security.step).toEqual({ do: 'review', who: 'security' });
  const partial = afterReview(security.thread, 'security', review);
  expect(partial.step).toMatchObject({ do: 'wait', note: expect.stringContaining('build - unavailable') });
  expect(execution(partial.thread).outcome).toBe('partial');
  expect(afterManager(partial.thread).step.do).toBe('wait');
});

test('a manual confirmation on the reviewed revision closes the last outstanding requirement', () => {
  const checked = recordChecks(thread([build, { ...manual, dependsOn: [] }]), [passed], 'v1', 1);
  const code = afterChecks(checked, [{ script: 'build', ok: true, tail: '' }]);
  const security = afterReview(code.thread, 'code', review);
  const partial = afterReview(security.thread, 'security', review);
  expect(partial.step.do).toBe('wait');
  const requirements = confirmManual(execution(partial.thread), 'manual', 6);
  const summary = finalProofGate(updateExecution(partial.thread, { requirements }));
  expect(summary.step.do).toBe('summary');
  const changed = updateExecution(summary.thread, { revision: 'v2' });
  expect(finalProofGate(changed).step.do).toBe('wait');
  expect(afterManager(changed).step.do).toBe('wait');
  expect(afterManager(updateExecution(summary.thread, { reviewedRevision: undefined })).step.do).toBe('wait');
  const result = afterManager(summary.thread);
  expect(result.step.do).toBe('finish');
  expect(execution(result.thread).outcome).toBe('completed');
});

test('an alignment that drops an approved requirement or moves it off its check needs the user', () => {
  const e = newExecution([build, csv, manual], 1, 1, 1);
  expect(weakenedRequirements(e, [build, csv, manual])).toEqual([]);
  expect(weakenedRequirements(e, [build, { ...csv, proof: 'manual' }, manual])).toEqual([]); // the user confirms: not weaker
  expect(weakenedRequirements(e, [csv, manual]).map((w) => w.id)).toEqual(['build']);
  expect(weakenedRequirements(e, [{ ...build, proof: 'review', check: undefined }, csv, manual])[0].change).toBe('build (Build): proof build -> review');
  expect(weakenedRequirements(e, [{ ...build, check: 'lint' }, csv, manual]).map((w) => w.id)).toEqual(['build']);
  expect(weakenedRequirements(e, [csv, manual], ['build'])).toEqual([]); // the user excluded the build themselves
});
