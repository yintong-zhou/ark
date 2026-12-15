import type { ExecutionState, Requirement } from '@shared/execution';
import { openRequirements } from './evidence';
import { budgetBlock } from './execution-budget';
import { fingerprint } from './recovery';

/** Main supplies the authorization, readiness, effect and price after applying the thread's policies. */
export type Candidate = {
  id: string;
  key: string;
  requirements: string[];
  authorized: boolean;
  ready: boolean;
  uncertain: boolean;
  direct: boolean;
  risk: number;
  cost: number;
  effect?: string;
  model?: string;
};

type SelectionOptions = {
  stop?: boolean;
  question?: string;
  retryAt?: number;
  reformulate?: { cause: string; evidence: string; model?: string };
};
export type Selection =
  | { kind: 'stop' | 'realign' | 'define' | 'complete' }
  | { kind: 'execute'; id: string }
  | { kind: 'replan'; key: string }
  | { kind: 'ask'; question: string }
  | { kind: 'wait'; retryAt?: number }
  | { kind: 'partial'; reason: string };

type Ranked = { candidate: Candidate; priority: number; coverage: number };

function compare(a: Ranked, b: Ranked): number {
  return b.priority - a.priority || b.coverage - a.coverage ||
    Number(b.candidate.direct) - Number(a.candidate.direct) ||
    a.candidate.risk - b.candidate.risk || a.candidate.cost - b.candidate.cost;
}

function rank(candidate: Candidate, ready: Requirement[]): Ranked | undefined {
  const served = ready.filter((r) => candidate.requirements.includes(r.id));
  if (!served.length) return undefined;
  return { candidate, priority: Math.max(...served.map((r) => r.priority)), coverage: served.length };
}

/** Inputs are snapshots. The caller persists the key and spends a step before executing or replanning. */
export function selectAction(state: ExecutionState, candidates: Candidate[], options: SelectionOptions = {}): Selection {
  if (options.stop || state.outcome === 'cancelled') return { kind: 'stop' };
  if (state.requestSeq !== state.alignedSeq) return { kind: 'realign' };
  if (!state.requirements.some((r) => r.status !== 'superseded')) return { kind: 'define' };
  const open = openRequirements(state);
  if (!open.length) return { kind: 'complete' };
  const exhausted = budgetBlock(state.budget);
  if (exhausted) return { kind: 'partial', reason: exhausted };

  const verified = new Set(state.requirements.filter((r) => r.status === 'verified' && r.evidence).map((r) => r.id));
  const ready = open.filter((r) => r.dependsOn.every((id) => verified.has(id)));
  const tried = new Set(state.attempts.map((a) => a.key));
  const ranked: Ranked[] = [];
  let blocked: string | undefined;
  for (const candidate of candidates) {
    if (candidate.authorized !== true || candidate.ready !== true || candidate.uncertain !== false) continue;
    if (!candidate.key || tried.has(candidate.key) || state.denied.includes(candidate.key)) continue;
    if (candidate.effect !== undefined && state.denied.includes(candidate.effect)) continue;
    if (!Number.isFinite(candidate.risk) || candidate.risk < 0) continue;
    const item = rank(candidate, ready);
    if (!item) continue;
    const reason = budgetBlock(state.budget, candidate.model, candidate.cost);
    if (reason) blocked ??= reason;
    else ranked.push(item);
  }
  const best = ranked.sort(compare)[0];
  if (best) return { kind: 'execute', id: best.candidate.id };

  const change = options.reformulate;
  if (change) {
    const key = fingerprint({ method: 'replan', requirements: [], cause: change.cause, inputs: [change.evidence] });
    const reason = budgetBlock(state.budget, change.model);
    if (!reason && !tried.has(key)) return { kind: 'replan', key };
    blocked ??= reason;
  }
  if (state.pendingQuestion === undefined && options.question?.trim()) return { kind: 'ask', question: options.question };
  if (options.retryAt !== undefined) return { kind: 'wait', retryAt: options.retryAt };
  if (state.pendingQuestion !== undefined) return { kind: 'wait' };
  return { kind: 'partial', reason: blocked ?? 'No eligible alternatives remain.' };
}
