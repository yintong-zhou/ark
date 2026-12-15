// Build rules: a pure state machine for the build loop (developer -> checks -> code review -> security review).
// The conductor applies the decision: it runs the step, and sets status, speaking and waitingOn.
// Nothing here mutates its input or touches status; `finish` only moves the thread phase to 'done'.
import { REVIEW_ROUNDS, type Build, type BuildPhase, type Control, type Difficulty, type Level, type PhaseSize, type Thread, type ThreadMessage } from '@shared/thread';
import { NOTES } from './protocol';
import { reviewer } from '@shared/roles';
import type { CheckResult } from './workspace';
import { missingProofs, openRequirements, proofReport, updateExecution } from './evidence';
import { classifyFailure, recoveryStrategy } from './recovery';
import type { Requirement } from '@shared/execution';

export type BuildStep =
  | { do: 'develop' }
  | { do: 'fix'; why: 'checks' | 'review' | 'user' | 'consult'; results?: CheckResult[]; strategy?: string }
  | { do: 'verify' }
  | { do: 'review'; who: 'code' | 'security'; retry?: string }
  | { do: 'escalate' }
  | { do: 'summary' }
  | { do: 'wait'; note?: string }
  | { do: 'finish' };
export type BuildDecision = { thread: Thread; step: BuildStep };

const WHO = { code: 'Code', security: 'Security' } as const;

/** A copy of the thread whose current phase is `edit`ed in place; `t.build` must exist. */
export function withPhase(t: Thread, edit: (p: BuildPhase) => void, extra: Partial<Thread> = {}): { thread: Thread; p: BuildPhase; build: Build } {
  const b = t.build!;
  const phases = b.phases.map((p, i) => (i === b.current ? { ...p } : p));
  const p = phases[b.current];
  edit(p);
  const build = { ...b, phases };
  return { thread: { ...t, ...extra, build }, p, build };
}

/** A failure sends the developer back, or blocks the phase once the rounds are spent. */
function fail(t: Thread, why: 'checks' | 'review', results?: CheckResult[], extra: Partial<Thread> = {}): BuildDecision {
  const blocked = t.build!.phases[t.build!.current].rounds >= REVIEW_ROUNDS;
  const { thread } = withPhase(t, (p) => {
    if (why === 'checks') p.failedChecks = (p.failedChecks ?? 0) + 1;
    if (blocked) p.step = 'blocked';
    else { p.rounds += 1; p.step = 'develop'; }
  }, extra);
  const attempts = t.build?.execution?.attempts;
  const cause = attempts?.findLast((a) => a.outcome === 'failed')?.cause;
  const repeated = !!cause && attempts!.filter((a) => a.cause === cause).length > 1;
  const failure = results?.filter((x) => !x.ok).map((x) => x.tail).join('\n') ?? '';
  const kind = classifyFailure(failure);
  const strategy = attempts && recoveryStrategy(kind === 'unknown' ? 'check' : kind, repeated || thread.build!.phases[thread.build!.current].rounds === REVIEW_ROUNDS);
  return { thread, step: blocked ? { do: 'escalate' } : { do: 'fix', why, ...(results && { results }), ...(strategy && { strategy }) } };
}

export function startBuild(
  t: Thread, build: Omit<Build, 'current' | 'phases'> & { phases: { title: string; text: string; builder?: string; size?: PhaseSize }[] },
): BuildDecision {
  const phases = build.phases.map((p): BuildPhase => {
    const builder = p.builder && t.roles?.builders.includes(p.builder) ? p.builder : t.roles?.builders[0];
    return { title: p.title, text: p.text, ...(builder && { builder }), ...(p.size && { size: p.size }), step: 'develop', rounds: 0, notes: 0, open: 0 };
  });
  return { thread: { ...t, phase: 'build', retried: false, build: { ...build, phases, current: 0 } }, step: { do: 'develop' } };
}

/**
 * The tier a phase's turn runs at. The size comes from the plan, which an agent writes, so it never weakens the
 * security review: that one runs a minor phase at the normal level. A minor phase runs its builder and code reviewer
 * light until it is sent back once (checks or findings, counted over all rounds: the user unblocking a phase resets
 * `rounds`, not this), then at normal weight. A normal phase keeps the old rule (a hard request reviews one level
 * up); a major one runs heavy. atLevel keeps a locked model as it is.
 */
export function phaseLevel(p: BuildPhase, role: 'builder' | 'code' | 'security', difficulty?: Difficulty, requirements: Requirement[] = []): Level {
  if (requirements.some((r) => r.risk === 'high') || p.rounds >= REVIEW_ROUNDS) return 'heavy';
  const sentBack = p.rounds > 0 || p.notes > 0 || (p.failedChecks ?? 0) > 0;
  const uncertain = requirements.some((r) => r.dependsOn.length || r.blocker);
  const size = p.size === 'minor' && (sentBack || role === 'security' || uncertain) ? undefined : p.size;
  if (size === 'minor') return 'light';
  if (size === 'major') return 'heavy';
  return role !== 'builder' && difficulty === 'hard' ? 'heavy' : 'standard';
}

export function afterChecks(t: Thread, results: CheckResult[], unread = false): BuildDecision {
  const passed = results.filter((r) => r.ok && !r.skipped).map((r) => r.script);
  if (results.some((r) => !r.ok && !r.skipped)) return fail(withPhase(t, (p) => { p.checks = passed; }).thread, 'checks', results);
  const code = reviewer(t, 'code');
  const security = reviewer(t, 'security');
  const { thread } = withPhase(t, (p) => { p.checks = passed; p.open = 0; p.step = code ? 'review' : security ? 'security' : 'develop'; });
  if (code) return { thread, step: { do: 'review', who: 'code' } };
  if (security) return { thread, step: { do: 'review', who: 'security' } };
  return settlePhase(thread, unread);
}

function settlePhase(t: Thread, unread: boolean): BuildDecision {
  const { thread, p, build } = withPhase(t, () => {});
  if (p.open > 0) return fail(thread, 'review');
  if (unread) { p.step = 'develop'; return { thread, step: { do: 'fix', why: 'user' } }; }
  p.step = 'done';
  const e = build.execution;
  if (e) build.execution = { ...e, reviewedPhases: { ...e.reviewedPhases, [build.current]: e.revision ?? '' } };
  return advanceReviewedPhase(thread);
}

/** Do not dispatch a new builder when every result in the next phase needs an unverified prerequisite. */
export function advanceReviewedPhase(t: Thread): BuildDecision {
  const b = t.build!;
  const e = b.execution;
  if (b.current + 1 >= b.phases.length) return finalProofGate(t);
  if (e) {
    const next = openRequirements(e).filter((r) => r.phase === b.current + 2);
    const missing = new Set(openRequirements(e).filter((r) => r.phase <= b.current + 1).map((r) => r.id));
    if (next.length && next.every((r) => r.dependsOn.some((id) => missing.has(id)))) {
      const requirements = missingProofs(e).map((r, i) => r.phase <= b.current + 1 ? r : e.requirements[i]);
      const blocker = { reason: 'Missing prerequisite evidence', resume: 'Verify the previous phase before continuing.' };
      const thread = updateExecution(t, { requirements, reviewedRevision: e.revision, outcome: 'partial', blocker });
      return { thread, step: { do: 'wait', note: blocker.reason + '\n' + proofReport(thread.build!.execution!) } };
    }
  }
  const build = { ...b, current: b.current + 1 };
  return { thread: updateExecution({ ...t, build }, { reviewedRevision: undefined, outcome: 'running', blocker: undefined }), step: { do: 'develop' } };
}

/** Reached only through the phase's review gates or a saved, reviewed revision. */
export function finalProofGate(t: Thread): BuildDecision {
  const e = t.build?.execution;
  if (!e?.requirements.length) return { thread: t, step: { do: 'summary' } };
  if (!openRequirements(e).length && e.revision && e.requirements.every((r) => r.status === 'superseded' || r.evidence?.revision === e.revision)) {
    const done = withPhase(t, (p) => { p.step = 'done'; }).thread;
    return { thread: updateExecution(done, { reviewedRevision: e.revision, blocker: undefined }), step: { do: 'summary' } };
  }
  const requirements = missingProofs(e);
  const blocked = withPhase(t, (p) => { p.step = 'blocked'; }).thread;
  const blocker = { reason: 'Missing required evidence', resume: 'Complete the outstanding checks or confirm manual results.' };
  const thread = updateExecution(blocked, { requirements, reviewedRevision: e.revision, outcome: 'partial', blocker });
  return { thread, step: { do: 'wait', note: 'Partially completed.\n' + proofReport(thread.build!.execution!) } };
}

/** `unread`: the user wrote something the developer has not read yet; the phase cannot end before it does. */
export function afterReview(t: Thread, who: 'code' | 'security', control: Control | undefined, error?: string, unread = false): BuildDecision {
  if (error || control?.kind !== 'review') {
    if (!t.retried) return { thread: { ...t, retried: true }, step: { do: 'review', who, retry: NOTES.invalid(error ?? 'missing review block') } };
    return { thread: { ...t, retried: false }, step: { do: 'wait', note: `${WHO[who]} reviewer did not give a valid review. Reply to continue: your message goes to the developer, then the checks and both reviews run again.` } };
  }
  const n = control.findings.length;
  const keep = { retried: false };
  if (who === 'code') {
    const { thread } = withPhase(t, (p) => { p.open = n; p.notes += n; p.step = 'security'; }, keep);
    return reviewer(t, 'security') ? { thread, step: { do: 'review', who: 'security' } } : settlePhase(thread, unread);
  }
  const { thread } = withPhase(t, (q) => { q.open += n; q.notes += n; }, keep);
  return settlePhase(thread, unread);
}

export function afterBuildUser(t: Thread): BuildDecision {
  if (!t.build) return { thread: t, step: { do: 'wait' } };
  const { step } = t.build.phases[t.build.current];
  if (step === 'blocked') {
    return { thread: withPhase(t, (p) => { p.rounds = 0; p.step = 'develop'; }).thread, step: { do: 'fix', why: 'user' } };
  }
  if (step === 'develop') return { thread: t, step: { do: 'fix', why: 'user' } };
  // A reviewer starts fresh and never reads the user: the developer does, then the checks and both reviews run again.
  if (step === 'review' || step === 'security') return { thread: withPhase(t, (p) => { p.step = 'develop'; }).thread, step: { do: 'fix', why: 'user' } };
  return { thread: t, step: t.phase === 'done' ? { do: 'wait' } : { do: 'summary' } };
}

export function afterManager(t: Thread): BuildDecision {
  const b = t.build;
  const e = b?.execution;
  const valid = !e?.requirements.length || (e.revision && e.reviewedRevision === e.revision && !openRequirements(e).length &&
    e.requirements.every((r) => r.status === 'superseded' || r.evidence?.revision === e.revision));
  if (b && b.phases.every((p) => p.step === 'done') && valid) {
    return { thread: updateExecution({ ...t, phase: 'done' }, { outcome: 'completed', blocker: undefined }), step: { do: 'finish' } };
  }
  return { thread: t, step: { do: 'wait' } };
}

/** The findings of every review that asked for changes in messages after `since`, in order. */
export function openPoints(messages: ThreadMessage[], since: number): string[] {
  return messages.flatMap((m) =>
    m.kind === 'agent' && m.seq > since && m.control?.kind === 'review' && !m.control.pass ? m.control.findings : []);
}
