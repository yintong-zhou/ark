import type { ActionKind, Attempt, ExecutionState, Requirement, Thread } from '@shared/thread';
import { selectAction, type Candidate } from './decision-engine';
import { openRequirements, updateExecution } from './evidence';
import { budgetBlock, spendStep } from './execution-budget';
import { fingerprint, normalizeCause } from './recovery';

export class ExecutionBlocked extends Error {}

export type Action = { kind: ActionKind; strategy: string; requirements?: string[]; key?: string; inputs?: string[] };

export function phaseRequirements(t: Thread): Requirement[] {
  const b = t.build!;
  return b.execution?.requirements.filter((r) => r.status !== 'superseded' && r.phase === b.current + 1) ?? [];
}

/** Score independent work inside the approved phase without reordering dependent phases or review gates. */
export function chooseFocus(t: Thread, strategy: string): Requirement | undefined {
  const e = t.build?.execution;
  if (!e?.requirements.length) return;
  const items = phaseRequirements(t).filter((r) => r.status !== 'verified');
  const possible: Candidate[] = items.map((r) => ({
    id: r.id, requirements: [r.id], authorized: true, ready: !r.blocker && r.proof !== 'manual',
    uncertain: !!e.uncertainWrite, key: actionKey(t, { kind: 'develop', strategy, requirements: [r.id] }),
    direct: r.proof === 'check', risk: r.risk === 'high' ? 2 : r.risk === 'low' ? 0 : 1, cost: 0,
  }));
  const choice = selectAction(e, possible);
  return choice.kind === 'execute' ? items.find((r) => r.id === choice.id) : undefined;
}

export function orderedChecks(t: Thread, checks: string[]): string[] {
  const e = t.build?.execution;
  if (!e || !openRequirements(e).length) return checks;
  const items = openRequirements(e).filter((r) => r.phase <= t.build!.current + 1);
  const pending = checks.map((script): Candidate => {
    const requirements = items.filter((r) => r.check === script).map((r) => r.id);
    return { id: script, key: fingerprint({ method: script, requirements, environment: e.revision }),
      requirements, ready: true, authorized: true, direct: true, uncertain: false, risk: 0, cost: 0 };
  });
  const result: string[] = [];
  while (pending.length) {
    const next = selectAction(e, pending);
    if (next.kind !== 'execute') break;
    result.push(next.id);
    pending.splice(pending.findIndex((a) => a.id === next.id), 1);
  }
  return [...result, ...pending.map((a) => a.id)];
}

function actionKey(t: Thread, action: Action): string {
  const b = t.build!;
  const e = b.execution!;
  const cause = e.attempts.findLast((a) => a.outcome === 'failed' && a.phase === b.current + 1)?.cause;
  return fingerprint({
    method: action.kind + ':' + action.strategy, cause,
    requirements: action.requirements ?? phaseRequirements(t).map((r) => r.id),
    inputs: [String(b.current), String(e.alignedSeq), String(e.resumeCount ?? 0), ...(action.inputs ?? [])],
    environment: e.revision ?? b.phases[b.current].base,
  });
}

/** Charge first. main saves this state before running tools or issuing a model turn. */
export function beginAction(t: Thread, action: Action, model?: string): Thread {
  const e = t.build?.execution;
  if (!e) return t;
  const reason = budgetBlock(e.budget, model);
  if (e.uncertainWrite && action.kind === 'develop') throw new ExecutionBlocked('Inspect the previous write before continuing.');
  if (reason) throw new ExecutionBlocked(reason);
  const phase = t.build!.current + 1;
  const interrupted = e.attempts.at(-1);
  const readAgain = interrupted?.outcome === 'interrupted' && interrupted.kind === action.kind && action.kind !== 'develop';
  const key = action.key ?? actionKey(t, readAgain ? { ...action, inputs: [...(action.inputs ?? []), interrupted.key] } : action);
  if (e.denied.includes(key)) throw new ExecutionBlocked('The requested effect was denied.');
  if (e.attempts.some((a) => a.key === key)) throw new ExecutionBlocked('This method was already tried with the same evidence.');
  const ids = action.requirements ?? phaseRequirements(t).map((r) => r.id);
  const attempt: Attempt = { kind: action.kind, key, phase, requirements: ids, strategy: action.strategy, at: Date.now(), outcome: 'running' };
  const requirements = e.requirements.map((r): Requirement => ids.includes(r.id) && r.status === 'pending' ? { ...r, status: 'in_progress' } : r);
  return updateExecution(t, { attempts: [...e.attempts, attempt], budget: spendStep(e.budget), requirements, outcome: 'running', blocker: undefined });
}

export function endAction(t: Thread, outcome: Attempt['outcome'], message?: string, resultSeq?: number): Thread {
  const e = t.build?.execution;
  const active = e?.attempts.at(-1);
  if (!e || !active || active.outcome !== 'running') return t;
  const attempts = [...e.attempts.slice(0, -1), { ...active, outcome, endedAt: Date.now(), ...(message && { cause: normalizeCause(message) }) }];
  const delegations = e.delegations.map((d) => d.status !== 'pending' ? d : {
    ...d, status: outcome === 'succeeded' ? 'done' as const : 'failed' as const, resultSeq,
  });
  return updateExecution(t, { attempts, delegations });
}

export function interruptExecution(t: Thread): Thread {
  const e = t.build?.execution;
  const last = e?.attempts.at(-1);
  if (t.phase !== 'build' || !e || !last || last.outcome !== 'running') return t;
  const uncertainWrite = e.uncertainWrite || last.kind === 'develop';
  const stopped = endAction(t, uncertainWrite ? 'uncertain' : 'interrupted');
  return updateExecution(stopped, { uncertainWrite, outcome: 'blocked', blocker: {
    reason: uncertainWrite ? 'The builder stopped with an uncertain result.' : 'Execution interrupted.',
    resume: uncertainWrite ? 'Inspect the worktree and confirm what took effect before resuming.' : 'Resume after checking the project state.',
  } });
}

export function executionContext(e: ExecutionState): string {
  const recent = e.attempts.filter((a) => a.outcome !== 'running').slice(-5).map((a) =>
    `${a.strategy}: ${a.outcome}${a.cause ? ' (' + a.cause.split(':')[0] + ')' : ''}`);
  return [
    `Steps remaining: ${e.budget.limit - e.budget.used}. Previous attempts: ${recent.join(' / ') || 'none'}.`,
    e.denied.length ? 'Previously denied effects remain forbidden. Do not retry them through equivalent tools.' : '',
    e.excludedBuilds?.length ? 'User excluded these builds. Do not invoke them: ' + e.excludedBuilds.join(', ') + ' (* means all builds).' : '',
    'Preserve valid evidence. Use an authorized alternative only if it meets the same criterion and method constraints.',
  ].filter(Boolean).join('\n');
}
