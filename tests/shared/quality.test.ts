import { expect, test } from 'vitest';
import type { Build, BuildPhase, ThreadMessage } from '@shared/thread';
import { qualityLines, qualityReport, spendText } from '@shared/quality';

const phase = (o: Partial<BuildPhase> = {}): BuildPhase => ({ title: 'P', text: 'T', step: 'develop', rounds: 0, notes: 0, open: 0, ...o });
const build = (phases: BuildPhase[], o: Partial<Build> = {}): Build => ({ worktree: 'w', branch: 'b', plan: 'p', phases, current: 0, ...o });
let seq = 0;
const agent = (model: string, input: number, output: number, cached = 0) =>
  ({ kind: 'agent', seq: ++seq, at: 0, agent: 'a', text: '', model, tokens: { input, cached, output } }) as ThreadMessage;
const marker = (index: number, cycle?: number) => ({ kind: 'phase', seq: ++seq, at: 0, index, ...(cycle && { cycle }) }) as ThreadMessage;

test('no report before the build', () => expect(qualityReport([], undefined)).toBeUndefined());

test('agent turns go to the phase whose marker came last; earlier turns are planning', () => {
  const b = build([phase({ title: 'A', size: 'minor', step: 'done' }), phase({ title: 'B', step: 'done', rounds: 1, notes: 2, failedChecks: 1 })], { current: 1 });
  const r = qualityReport([agent('m', 100, 10), marker(0), agent('m', 50, 5), marker(1), agent('m', 200, 20), agent('m', 30, 3)], b)!;
  expect(r.planning.tokens).toBe(110);
  expect(r.phases.map((p) => p.tokens)).toEqual([55, 253]);
  expect(r.total.tokens).toBe(418);
  expect(r.phases[1]).toMatchObject({ size: 'normal', rounds: 1, findings: 2, failedChecks: 1, outcome: 'done' });
  expect(r.firstPass).toEqual({ passed: 1, done: 2 });
  expect(r.perDone).toBe(154);
  expect(r.bySize).toEqual({ minor: { phases: 1, tokens: 55, passed: 1, done: 1 }, normal: { phases: 1, tokens: 253, passed: 0, done: 1 } });
});

test('an earlier cycle\'s phases and the turns after the summary are kept apart from planning', () => {
  const b = build([phase({ step: 'done' })], { cycle: 2 });
  const msgs = [agent('m', 3, 0), marker(0), agent('m', 40, 0), marker(0, 2), agent('m', 10, 0)];
  const r = qualityReport([...msgs, agent('m', 7, 0)], { ...b, summaryAt: msgs.at(-1)!.seq })!;
  expect(r.phases[0].tokens).toBe(10);
  expect(r.planning.tokens).toBe(3);
  expect(r.earlier.tokens).toBe(40);
  expect(r.after.tokens).toBe(7);
  expect(r.total.tokens).toBe(60);
  expect(r.flags).toEqual([]); // the earlier cycle does not make planning look heavy
  expect(qualityLines(r)).toEqual(expect.arrayContaining(['Earlier build cycles: 40 tokens', 'Summary and follow-ups: 7 tokens']));
});

test('cost sums the priced models and says when one has no price', () => {
  const r = qualityReport([marker(0), agent('claude-sonnet-5-5', 1_000_000, 0), agent('unknown-model', 5, 5)], build([phase()]))!;
  expect(r.phases[0].usd).toBeCloseTo(2);
  expect(r.phases[0].unpriced).toBe(true);
  expect(spendText(r.phases[0])).toBe('1M tokens, ~$2.00+');
  expect(spendText({ tokens: 1500, usd: 0, unpriced: true })).toBe('1.5K tokens');
});

test('outcome follows the phase step and the current index', () => {
  const r = qualityReport([], build([phase({ step: 'done' }), phase({ step: 'blocked' }), phase(), phase()], { current: 2 }))!;
  expect(r.phases.map((p) => p.outcome)).toEqual(['done', 'blocked', 'running', 'pending']);
});

test('flags a minor phase sent back, a major phase that passed clean, and planning over half the tokens', () => {
  const b = build([phase({ title: 'Tiny', size: 'minor', rounds: 2, step: 'done' }), phase({ title: 'Big', size: 'major', step: 'done' })], { current: 1 });
  const r = qualityReport([agent('m', 900, 0), marker(0), agent('m', 50, 0), marker(1), agent('m', 50, 0)], b)!;
  expect(r.flags).toEqual([
    '"Tiny" was sized minor but was sent back 2 times: a normal size would have fit.',
    '"Big" was sized major and passed first time with no findings: a normal size may have been enough.',
    "Planning and coordination used 90% of this cycle's tokens.",
  ]);
  const lines = qualityLines(r, { a: 'Ann' });
  expect(lines[0]).toContain('Tiny [minor]');
  expect(lines).toContain("Planning and coordination used 90% of this cycle's tokens.");
});

test('execution metrics count verified requirements and recovery without counting superseded requirements', () => {
  const execution = {
    version: 1, requestSeq: 1, alignedSeq: 1, outcome: 'partial', denied: [], delegations: [], revision: 'rev', budget: { limit: 20, used: 2, spentUsd: 0 },
    requirements: [
      { id: 'a', title: 'A', phase: 1, priority: 1, dependsOn: [], expected: 'proof', proof: 'check', status: 'verified', evidence: { source: 'check', detail: 'build', revision: 'rev', at: 2 } },
      { id: 'b', title: 'B', phase: 1, priority: 1, dependsOn: [], expected: 'proof', proof: 'manual', status: 'blocked' },
      { id: 'c', title: 'C', phase: 1, priority: 1, dependsOn: [], expected: 'proof', proof: 'manual', status: 'superseded' },
    ],
    attempts: [
      { key: '1', kind: 'verify', requirements: ['a'], phase: 1, strategy: 'test', at: 1, outcome: 'failed' },
      { key: '2', kind: 'verify', requirements: ['a'], phase: 1, strategy: 'test again', at: 2, outcome: 'succeeded' },
    ],
  } as NonNullable<Build['execution']>;
  const report = qualityReport([], build([phase({ step: 'done' })], { execution }))!;
  expect(report.phases[0].outcome).toBe('blocked');
  expect(report.execution).toEqual({ verified: 1, total: 2, attempts: 2, retries: 1, recovered: 1, failed: 1 });
  const noProof = { ...execution, requirements: execution.requirements.map((r) => r.id === 'a' ? { ...r, evidence: undefined } : r), attempts: [...execution.attempts, { ...execution.attempts[1], kind: 'delegate' as const }] };
  expect(qualityReport([], build([phase()], { execution: noProof }))!.execution?.recovered).toBe(0);
  const staleProof = { ...execution, revision: 'new' };
  expect(qualityReport([], build([phase()], { execution: staleProof }))!.execution?.recovered).toBe(0);
  const superseded = { ...execution, requirements: execution.requirements.map((r) => r.id === 'a' ? { ...r, status: 'superseded' as const } : r) };
  expect(qualityReport([], build([phase()], { execution: superseded }))!.execution).toMatchObject({ failed: 0, recovered: 0, retries: 0 });
});
