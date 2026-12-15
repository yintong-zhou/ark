import type { CheckRecord, Control, Evidence, ExecutionState, Requirement, RequirementInput, Thread } from '@shared/thread';
import type { CheckResult, Workspace } from './workspace';
import { initialBudget } from './execution-budget';
import { buildExcluded } from './requirements';

export function newExecution(items: RequirementInput[], phases: number, requestSeq: number, alignedSeq: number, maxUsd?: number): ExecutionState {
  return {
    version: 1, originalSeq: requestSeq, requestSeq: alignedSeq, alignedSeq, requirements: items.map((item) => ({ ...item, status: 'pending' })),
    attempts: [], budget: initialBudget(phases, maxUsd), delegations: [], denied: [], outcome: 'running',
  };
}

export function updateExecution(t: Thread, patch: Partial<ExecutionState>): Thread {
  if (!t.build?.execution) return t;
  return { ...t, build: { ...t.build, execution: { ...t.build.execution, ...patch } } };
}

export function openRequirements(e: ExecutionState): Requirement[] {
  return e.requirements.filter((r) => r.status !== 'superseded' && !(r.status === 'verified' && r.evidence));
}

export function checkRecords(scripts: string[], results: CheckResult[], denied: boolean, revision?: string): CheckRecord[] {
  const byName = new Map(results.map((result) => [result.script, result]));
  return [...new Set([...scripts, ...byName.keys()])].map((script) => {
    const result = byName.get(script);
    const outcome = denied ? 'denied' : !result ? 'interrupted' : result.skipped ? 'skipped' :
      result.ok ? 'passed' : /^(stopped|timed out|output over)/.test(result.tail) ? 'interrupted' : 'failed';
    return { script, outcome, revision };
  });
}

/** Read before and after each proof collection. A clean HEAD is the only reusable snapshot. */
export async function cleanRevision(ws: Workspace, dir: string): Promise<string | undefined> {
  const head = await ws.head(dir);
  return head && !(await ws.changes(dir)).length ? head : undefined;
}

function resolveDependencies(items: Requirement[]): Requirement[] {
  const ready = new Set<string>();
  for (let n = 0; n < items.length; n++) {
    const before = ready.size;
    for (const r of items) {
      if (r.status !== 'superseded' && r.evidence && r.dependsOn.every((id) => ready.has(id))) ready.add(r.id);
    }
    if (before === ready.size) break;
  }
  return items.map((r) => {
    if (r.status === 'superseded') return r;
    if (ready.has(r.id)) return { ...r, status: 'verified', blocker: undefined };
    if (r.evidence) return { ...r, status: 'blocked', blocker: { reason: 'Missing prerequisite evidence', resume: 'Verify the dependencies first.' } };
    return r.status === 'verified' ? { ...r, status: 'pending' } : r;
  });
}

/** A change to a prerequisite also invalidates dependent evidence, even if its wording stayed the same. */
export function alignRequirements(e: ExecutionState, next: RequirementInput[]): Requirement[] {
  const same = new Set<string>();
  const byId = new Map(e.requirements.map((r) => [r.id, r]));
  for (const r of next) {
    const prev = byId.get(r.id);
    if (prev && prev.status !== 'superseded' && prev.title === r.title && prev.expected === r.expected &&
      prev.phase === r.phase && prev.proof === r.proof && prev.check === r.check &&
      prev.dependsOn.join(',') === r.dependsOn.join(',')) same.add(r.id);
  }
  for (let n = 0; n < next.length; n++) {
    const before = same.size;
    for (const r of next) if (!r.dependsOn.every((id) => same.has(id))) same.delete(r.id);
    if (same.size === before) break;
  }
  const active = next.map((r): Requirement => same.has(r.id) ? { ...byId.get(r.id)!, ...r } : { ...r, status: 'pending' });
  const old = e.requirements.filter((r) => !next.some((a) => a.id === r.id)).map((r): Requirement => ({ ...r, status: 'superseded' }));
  return resolveDependencies([...active, ...old]);
}

/**
 * Approved requirements an alignment would drop or move off the project check that proved them: only the user may accept
 * that. A build the user excluded in the thread is their own decision, not a weakening.
 */
export function weakenedRequirements(e: ExecutionState, next: RequirementInput[], excluded: string[] = []): { id: string; change: string }[] {
  return e.requirements.flatMap((r) => {
    if (r.status === 'superseded' || (r.check && buildExcluded(r.check, excluded))) return [];
    const n = next.find((x) => x.id === r.id);
    if (!n) return [{ id: r.id, change: `${r.id} (${r.title}): removed` }];
    if (r.proof === 'check' && (n.proof !== 'check' || n.check !== r.check)) {
      return [{ id: r.id, change: `${r.id} (${r.title}): proof ${r.check} -> ${n.proof === 'check' ? n.check : n.proof}` }];
    }
    return [];
  });
}

/** The planner's fields of the active requirements, to restore the approved version of some of them. */
export const activeInputs = (e: ExecutionState): RequirementInput[] => e.requirements
  .filter((r) => r.status !== 'superseded')
  .map(({ id, title, phase, priority, dependsOn, expected, proof, check, risk }) => ({
    id, title, phase, priority, dependsOn, expected, proof, ...(check !== undefined && { check }), ...(risk !== undefined && { risk }),
  }));

export function recordChecks(t: Thread, records: CheckRecord[], revision: string | undefined, at: number): Thread {
  const e = t.build?.execution;
  if (!e) return t;
  const phase = t.build!.current + 1;
  const requirements = e.requirements.map((r): Requirement => {
    if (r.status === 'superseded' || r.phase > phase) return r;
    if (r.proof !== 'check') {
      if (r.evidence && r.evidence.revision !== revision) return { ...r, status: 'pending', evidence: undefined, blocker: undefined };
      return r;
    }
    const result = records.find((item) => item.script === r.check);
    if (revision && result?.outcome === 'passed' && result.revision === revision) {
      const evidence: Evidence = { source: 'check', detail: result.script, revision, at };
      return { ...r, status: 'verified', evidence, blocker: undefined };
    }
    const why = result?.outcome === 'passed' ? 'worktree changed' : result?.outcome ?? 'unavailable';
    return { ...r, status: 'blocked', evidence: undefined, blocker: {
      reason: `${r.check} - ${why}`, resume: `Run ${r.check} successfully on the final revision.`,
    } };
  });
  return updateExecution(t, { requirements: resolveDependencies(requirements), revision, reviewedRevision: undefined });
}

/** Only an independent passing reviewer can attest to a review criterion. */
export function recordReview(t: Thread, reviewer: string, control: Control | undefined, seq: number): Thread {
  const b = t.build;
  const e = b?.execution;
  if (!b || !e?.revision || control?.kind !== 'review' || !control.pass || !control.verified?.length) return t;
  const revision = e.revision;
  const requirements = e.requirements.map((r): Requirement => {
    if (r.proof !== 'review' || r.status === 'superseded' || r.phase > b.current + 1 || b.phases[r.phase - 1]?.builder === reviewer) return r;
    const proof = control.verified?.find((item) => item.id === r.id);
    if (!proof) return r;
    return { ...r, status: 'verified', blocker: undefined, evidence: { source: 'review', detail: proof.detail, revision, at: Date.now(), seq } };
  });
  return updateExecution(t, { requirements: resolveDependencies(requirements) });
}

export function confirmManual(e: ExecutionState, id: string, seq: number): Requirement[] {
  if (!e.revision || !e.requirements.some((r) => r.id === id && !r.evidence && r.proof === 'manual' && r.status === 'blocked')) {
    throw new Error('No matching manual verification is pending');
  }
  return resolveDependencies(e.requirements.map((r): Requirement => r.id !== id ? r : {
    ...r, status: 'verified', blocker: undefined,
    evidence: { source: 'user', detail: r.expected, revision: e.revision!, at: Date.now(), seq },
  }));
}

export function missingProofs(e: ExecutionState): Requirement[] {
  return e.requirements.map((r): Requirement => {
    if (r.status !== 'superseded' && r.evidence && r.evidence.revision !== e.revision) {
      return { ...r, status: 'blocked', evidence: undefined, blocker: { reason: 'Outdated evidence', resume: 'Verify the current revision.' } };
    }
    if (r.status === 'superseded' || r.status === 'verified' || r.blocker) return r;
    const manual = r.proof === 'manual';
    return { ...r, status: 'blocked', blocker: {
      reason: manual ? 'Manual confirmation required' : 'Missing independent evidence',
      resume: manual ? r.expected : 'Obtain a passing review with evidence for this requirement.',
    } };
  });
}

export function proofReport(e: ExecutionState): string {
  return e.requirements.filter((r) => r.status !== 'superseded').map((r) =>
    `- ${r.id} (${r.status}): ${r.title} - ${r.evidence?.detail ?? r.blocker?.reason ?? r.expected}${r.blocker ? ' / ' + r.blocker.resume : ''}`).join('\n');
}
