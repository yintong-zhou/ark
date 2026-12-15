import type { ExecutionState, Thread } from '@shared/thread';
import { BUTTON_INSET } from './ui';

/** Evidence and recovery are read from main; board edits cannot certify a requirement. */
export function ExecutionPanel({ thread, pending, action }: { thread: Thread; pending: boolean; action: (kind: 'resume' | 'extend' | 'confirm' | 'cancel' | 'remove-cost-limit', id?: string) => void }) {
  const execution = thread.build?.execution;
  if (!execution || thread.phase === 'planning') return null;
  const active = thread.phase === 'build' && (thread.status === 'waiting' || thread.status === 'idle' || thread.status === 'error');
  const canAct = active && thread.limitCard === undefined && execution.pendingQuestion === undefined;
  return <ExecutionDetails execution={execution} active={active} canAct={canAct} pending={pending} action={action} />;
}

function ExecutionDetails({ execution, active, canAct, pending, action }: { execution: ExecutionState; active: boolean; canAct: boolean; pending: boolean; action: (kind: 'resume' | 'extend' | 'confirm' | 'cancel' | 'remove-cost-limit', id?: string) => void }) {
  const requirements = execution.requirements.filter((r) => r.status !== 'superseded');
  const verified = requirements.filter((r) => r.status === 'verified').length;
  return (
    <section aria-label="Build execution" className="mt-2 max-h-[480px] overflow-auto rounded-lg border border-border bg-surface p-2 text-[12px] text-secondary">
      <div className="flex flex-wrap justify-between gap-1 font-mono uppercase text-muted"><span>Build {execution.outcome}</span>{requirements.length > 0 && <span>{verified}/{requirements.length} verified</span>}</div>
      <p className="mt-1 font-mono text-muted">Steps {execution.budget.used}/{execution.budget.limit} - Estimated cost ${execution.budget.spentUsd.toFixed(2)}{execution.budget.unpriced ? ' + unpriced' : ''}{execution.budget.maxUsd !== undefined ? ` / $${execution.budget.maxUsd.toFixed(2)}` : ''}</p>
      {execution.blocker && <p className="mt-1 text-warning-text">{execution.blocker.reason} - Resume: {execution.blocker.resume}{execution.blocker.retryAt ? ` - ${new Date(execution.blocker.retryAt).toLocaleString()}` : ''}</p>}
      <ul className="mt-1 flex flex-col gap-1">
        {requirements.map((r) => <li key={r.id} className="border-t border-divider pt-1">
          <div className="flex flex-wrap justify-between gap-1"><span>{r.title}</span><span className="font-mono text-muted">Phase {r.phase} - Priority {r.priority} - {r.status.replace('_', ' ')}</span></div>
          <p className="text-muted">Expected ({r.proof}): {r.expected}{r.check ? ` - ${r.check}` : ''}</p>
          {r.dependsOn.length > 0 && <p className="text-muted">Depends on: {r.dependsOn.join(', ')}</p>}
          {r.evidence && <p>Evidence ({r.evidence.source}, {r.evidence.revision}): {r.evidence.detail}</p>}
          {r.blocker && <p className="text-warning-text">{r.blocker.reason} - Resume: {r.blocker.resume}</p>}
          {canAct && !!execution.revision && execution.reviewedRevision === execution.revision && !r.evidence && r.proof === 'manual' && r.status === 'blocked' && <button className={`${BUTTON_INSET} mt-1`} disabled={pending} onClick={() => action('confirm', r.id)}>Confirm requirement</button>}
        </li>)}
      </ul>
      {execution.attempts.length > 0 && <details className="mt-1 text-muted"><summary className="cursor-pointer">Attempts ({execution.attempts.length})</summary><ul>{execution.attempts.map((a, i) => <li key={`${a.key}-${i}`}>{a.kind} - {a.outcome} - {a.strategy}</li>)}</ul></details>}
      {execution.delegations.length > 0 && <details className="mt-1 text-muted"><summary className="cursor-pointer">Delegations ({execution.delegations.length})</summary><ul>{execution.delegations.map((d, i) => <li key={`${d.from}-${d.to}-${i}`}>{d.mode}: {d.from} to {d.to} - {d.status} - {d.task}</li>)}</ul></details>}
      {active && <div className="mt-2 flex flex-wrap gap-1">
        {canAct && execution.budget.maxUsd !== undefined && <button className={BUTTON_INSET} disabled={pending} onClick={() => action('remove-cost-limit')}>Remove cost limit</button>}
        {canAct && execution.budget.used >= execution.budget.limit && <button className={BUTTON_INSET} disabled={pending} onClick={() => action('extend')}>Extend budget +20</button>}
        {canAct && (execution.outcome === 'blocked' || execution.outcome === 'partial') && <button className={BUTTON_INSET} disabled={pending} onClick={() => action('resume')}>{execution.uncertainWrite ? 'I checked the effects - resume' : 'Resume blocked work'}</button>}
        {execution.outcome !== 'cancelled' && execution.outcome !== 'completed' && <button className={BUTTON_INSET} disabled={pending} onClick={() => action('cancel')}>Cancel build</button>}
      </div>}
    </section>
  );
}
