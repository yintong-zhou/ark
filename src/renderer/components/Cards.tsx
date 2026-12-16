import { StateIcon } from './Icons';
import { useEffect, useState, type ReactNode } from 'react';
import type { AgentDef, EngineId } from '@shared/agent-file';
import { EFFORTS, ENGINE_LABEL, type LimitChoice } from '@shared/limit';
import { MANAGER, type BuildPhase, type Control, type ExecutionState, type PhaseStep, type RequirementInput, type Roles, type ThreadMessage } from '@shared/thread';
import { parsePhases } from '@shared/plan';
import { roleLabels } from '@shared/roles';
import { AgentAvatar } from './Avatar';
import { Markdown } from './Markdown';
import { Select } from './Select';
import { BUTTON_INSET, CTA } from './ui';

/**
 * A card inside a message: a softly raised surface, 640px at most. A thin elbow joins it to the message
 * above, the way a thread reply is joined; it lands on the card's first line (22px line + 16px padding).
 */
function Card({ children }: { children: ReactNode }) {
  return (
    <div className="surface-card relative ml-2 mt-1.5 max-w-[640px] rounded-lg bg-surface p-2 before:absolute before:-left-2 before:-top-1.5 before:h-[39px] before:w-2 before:rounded-bl-sm before:border-b before:border-l before:border-border-strong">
      {children}
    </div>
  );
}

/** The team and ask cards; only the one `actionable` returns has its controls. */
export function Cards({ control, name, agents, active, pending, send, approve }: {
  control: Control; name: (id: string) => string; agents: AgentDef[]; active: boolean; pending: boolean;
  send: (text: string) => void; approve: (ids: string[]) => void;
}) {
  if (control.kind === 'team') return <TeamCard control={control} name={name} agents={agents} active={active} pending={pending} approve={approve} />;
  if (control.kind !== 'ask') return null;
  return (
    <Card>
      <p className="flex gap-1 whitespace-pre-wrap break-words leading-[22px] text-secondary"><span className="flex h-[22px] items-center"><StateIcon kind="question" className="size-2 text-muted" /></span><span className="min-w-0">{control.question}</span></p>
      {active && control.choices.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {control.choices.map((c) => (
            <button key={c} onClick={() => send(c)} disabled={pending} className={BUTTON_INSET}>{c}</button>
          ))}
        </div>
      )}
    </Card>
  );
}

function TeamCard({ control, name, agents, active, pending, approve }: {
  control: Extract<Control, { kind: 'team' }>; name: (id: string) => string; agents: AgentDef[]; active: boolean; pending: boolean;
  approve: (ids: string[]) => void;
}) {
  const [added, setAdded] = useState<string[]>([]);
  const picked = control.picks.map((p) => p.agent);
  const options = agents.filter((a) => a.id !== MANAGER && !picked.includes(a.id) && !added.includes(a.id));
  return (
    <Card>
      <p className="head flex items-center gap-1 leading-[22px]"><StateIcon kind="team" className="size-2 text-muted" />Proposed team</p>
      {control.difficulty && <p className="text-meta text-muted">{control.difficulty === 'easy' ? 'Easy request' : 'Hard request'}</p>}
      <ul className="mt-1 flex flex-col gap-1">
        {control.picks.map((p) => (
          <li key={p.agent} className="flex gap-1">
            <AgentAvatar agent={agents.find((a) => a.id === p.agent)} name={name(p.agent)} size={24} inset />
            <div className="flex min-w-0 flex-col">
              <span className="head leading-[24px]">{name(p.agent)}</span>
              <span className="flex flex-wrap gap-[4px]">{roleLabels(control.roles, p.agent).map((role) => <span key={role} className="rounded-full border border-border px-1 text-meta text-muted">{role}</span>)}</span>
              <span className="text-muted">{p.reason}</span>
            </div>
          </li>
        ))}
        {added.map((id) => (
          <li key={id} className="flex items-center gap-1">
            <AgentAvatar agent={agents.find((a) => a.id === id)} name={name(id)} size={24} inset />
            <span className="head">{name(id)}</span>
          </li>
        ))}
      </ul>
      {control.leftOut && <p className="mt-1 flex gap-1 whitespace-pre-wrap text-muted" title="Left out"><span className="flex h-[22px] items-center"><StateIcon kind="blocked" className="size-2 text-muted" /></span><span className="min-w-0">{control.leftOut}</span></p>}
      {active && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Select inset label="Add an agent from the catalog" value="" placeholder="Add from catalog" onChange={(v) => setAdded([...added, v])} options={options.map((a) => ({ value: a.id, label: a.name }))} />
          {/* the manager leads every thread; main puts it first and drops a repeat */}
          <button onClick={() => approve([...picked, ...added])} disabled={pending} className={`${CTA} ml-auto`}><StateIcon kind="check" />Approve team</button>
        </div>
      )}
    </Card>
  );
}

export function PlanCard({ text, active, pending, start, roles, name, onLink, requirements, ask }: { text: string; active: boolean; pending: boolean; start: (maxUsd?: number) => void; roles?: Roles; name: (id: string) => string; onLink?: (href: string) => void; requirements?: RequirementInput[]; ask?: boolean }) {
  const [limit, setLimit] = useState('');
  const phases = parsePhases(text);
  const builds = phases.map((phase, i) => {
    const id = phase.builder && roles?.builders.includes(phase.builder) ? phase.builder : roles?.builders[0];
    // the size picks the builder's and code reviewer's model, so the user sees it before Start build
    return `Phase ${i + 1} - ${id ? name(id) : 'none'}${phase.size ? ` (${phase.size}: ${phase.size === 'minor' ? 'lighter' : 'strongest'} model)` : ''}`;
  }).join(', ');
  return (
    <Card>
      <details open={active}>
        <summary className="head cursor-pointer leading-[22px] marker:text-muted"><span className="inline-flex items-center gap-1 align-middle"><StateIcon kind="plan" className="size-2 text-muted" />Plan</span></summary>
        <Markdown text={text} className="mt-1 text-neutral-light" onLink={onLink} />
      </details>
      <div className="mt-1 text-meta text-muted">
        <p>{`Builds: ${builds || 'none'}`}</p>
        <p>{`Code review: ${roles?.codeReview ? name(roles.codeReview) : 'none'}`}</p>
        <p>{`Security review: ${roles?.securityReview ? name(roles.securityReview) : 'none'}`}</p>
      </div>
      {!!requirements?.length && <ul className="mt-1 text-muted">{requirements.map((r) => <li key={r.id} className="mt-1"><span className="text-secondary">Phase {r.phase}: {r.title}</span><br />Expected ({r.proof}): {r.expected}{r.check ? ` - ${r.check}` : ''}{r.dependsOn.length ? ` - Depends on: ${r.dependsOn.join(', ')}` : ''}</li>)}</ul>}
      {active && (
        <div className="mt-2">
          {ask && <label className="mb-1 flex flex-col gap-1 text-muted">Build cost limit (USD) <input type="number" min="0.01" step="0.01" value={limit} onChange={(e) => setLimit(e.target.value)} className="rounded border border-border bg-primary px-1 text-secondary" />
            <span>Estimated between turns. A turn can exceed this amount. Unpriced models pause the build.</span></label>}
          <button onClick={() => start(limit ? Number(limit) : undefined)} disabled={pending || (!!limit && (!Number.isFinite(Number(limit)) || Number(limit) <= 0))} className={CTA}><StateIcon kind="start" />Start build</button>
        </div>
      )}
    </Card>
  );
}

const STATE: Record<PhaseStep, string> = { develop: 'In progress', review: 'In review', security: 'In review', blocked: 'Blocked', done: 'Done' };
const ORDER: PhaseStep[] = ['develop', 'review', 'security', 'done'];

/** One build phase: where it stands, and what each step of it has done. Reads the live phase, so it updates in place. */
export function PhaseCard({ phase, index, total, builder, reviews, execution }: { phase: BuildPhase; index: number; total: number; builder?: string; reviews: { code: boolean | undefined; security: boolean | undefined }; execution?: ExecutionState }) {
  // a blocked phase stopped in the step it was sent back from; show it as the current development one
  const at = phase.step === 'blocked' ? 0 : ORDER.indexOf(phase.step);
  const finished = phase.step === 'done';
  const requirements = execution?.requirements.filter((r) => r.phase === index + 1 && r.status !== 'superseded');
  const incomplete = requirements?.some((r) => r.status !== 'verified');
  const phaseLabel = requirements?.some((r) => r.status === 'blocked') ? 'Blocked' : incomplete && (finished || execution?.outcome === 'partial' || execution?.outcome === 'cancelled') ? 'Partial' : STATE[phase.step];
  const state = (i: number) => (i < at || finished ? 'done' : i === at && phase.step !== 'blocked' ? 'running' : 'pending') as 'done' | 'running' | 'pending';
  const checks = phase.checkResults ? (phase.checkResults.length ? phase.checkResults.map((r) => `${r.script}: ${r.outcome}`).join(', ') : 'None') : phase.checks === undefined ? undefined : phase.checks.length === 0 ? 'None' : phase.checks.join(', ');
  const checksPassed = phase.checkResults ? phase.checkResults.length > 0 && phase.checkResults.every((r) => r.outcome === 'passed') : !!phase.checks?.length;
  const step = (i: number, ran: boolean | undefined, ok: string, running: string) => (ran === undefined ? 'Unknown' : !ran ? 'Skipped' : state(i) === 'done' ? ok : state(i) === 'running' ? running : 'Waiting');
  // the pipeline: Development, Review, Security, Checks, as equal columns split by hairlines
  const columns: { label: string; value: string; state: 'done' | 'running' | 'pending' }[] = [
    { label: 'development', value: builder ?? 'Builder', state: state(0) },
    { label: 'review', value: step(1, reviews.code, `${phase.notes} note${phase.notes === 1 ? '' : 's'}`, 'In review'), state: reviews.code ? state(1) : 'pending' },
    { label: 'security', value: step(2, reviews.security, 'Passed', 'In review'), state: reviews.security ? state(2) : 'pending' },
    { label: 'checks', value: checks ?? (at === 0 && !finished && phase.step !== 'blocked' ? 'Running' : 'Waiting'), state: checksPassed ? 'done' : checks !== undefined ? 'pending' : at === 0 && !finished && phase.step !== 'blocked' ? 'running' : 'pending' },
  ];
  return (
    <div className="surface-card overflow-hidden rounded-lg bg-surface">
      <div className="flex items-center gap-[12px] border-b border-divider px-2 py-[14px]">
        <span className="shrink-0 font-mono text-[11px] text-accent-ink">{String(index + 1).padStart(2, '0')}/{String(total).padStart(2, '0')}</span>
        <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-secondary">{phase.title}</span>
        <span className="inline-flex shrink-0 items-center gap-[7px] font-mono text-[10.5px] uppercase text-text-2">
          {phase.step === 'develop' || phase.step === 'review' || phase.step === 'security' ? <span aria-hidden className="size-[6px] rounded-full bg-accent-ink breathe" /> : null}
          {phaseLabel}
        </span>
      </div>
      {/* the pipeline: equal columns split by hairlines; the running step gets a faint Signal tint */}
      <ul className="grid grid-cols-2 sm:grid-cols-4">
        {columns.map((c, i) => (
          <li key={c.label} className={`flex min-w-0 flex-col gap-[6px] border-divider px-2 py-[12px] ${i < 3 ? 'sm:border-r' : ''} ${i % 2 === 0 ? 'max-sm:border-r' : ''} ${i < 2 ? 'max-sm:border-b' : ''} ${c.state === 'running' ? 'bg-accent/[0.07]' : ''}`}>
            <span className={`flex items-center gap-[4px] font-mono text-[10px] uppercase tracking-[0.1em] ${c.state === 'running' ? 'text-accent-ink' : 'text-muted'}`}>
              {c.state === 'done' && <StateIcon kind="check" className="size-[12px] text-accent-ink" />}
              {c.label}
            </span>
            <span className={`break-words text-[12.5px] ${c.state === 'running' ? 'text-secondary' : 'text-text-2'}`}>{c.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A tool the agent wants to use. Allow and Deny only while pending; after that the card says what was decided. */
export function ApprovalCard({ m, name, pending, decision, busy, answer }: {
  m: Extract<ThreadMessage, { kind: 'approval' }>; name: string; pending: boolean; decision: boolean | undefined; busy: boolean;
  answer: (allow: boolean) => void;
}) {
  return (
    <Card>
      <p className="head flex items-center gap-1 leading-[22px]"><StateIcon kind="lock" className="size-2 text-muted" />{name} wants to use {m.tool}</p>
      {m.detail && <pre className="mt-1 max-h-[160px] overflow-auto whitespace-pre-wrap break-all rounded-xs bg-primary p-1 font-mono text-meta text-neutral-light">{m.detail}</pre>}
      <div className="mt-2 flex items-center gap-1">
        {pending ? (
          <>
            <button onClick={() => answer(true)} disabled={busy} className={CTA}>Allow</button>
            <button onClick={() => answer(false)} disabled={busy} className={BUTTON_INSET}>Deny</button>
          </>
        ) : (
          <span className="flex items-center gap-1 text-muted">{decision === true ? <><StateIcon kind="check" />Allowed</> : decision === false ? <><StateIcon kind="blocked" />Denied</> : 'Expired'}</span>
        )}
      </div>
    </Card>
  );
}

/**
 * A usage limit stopped an agent. While pending: pick the engine, model and effort, edit the ready prompt, open the resume
 * notes, then continue on the new model or wait for the reset. After that the card only says what stopped.
 */
export function LimitCard({ m, name, pending, busy, onContinue, onWait, onOpen, allowCodex = true }: {
  allowCodex?: boolean;
  m: Extract<ThreadMessage, { kind: 'limit' }>; name: string; pending: boolean; busy: boolean;
  onContinue: (choice: LimitChoice, prompt: string) => void; onWait: () => void; onOpen: () => void;
}) {
  const [selected, setEngine] = useState<EngineId>(m.suggestion.engine);
  const [model, setModel] = useState(m.suggestion.model);
  const [effort, setEffort] = useState(m.suggestion.effort);
  const [prompt, setPrompt] = useState(m.prompt);
  const [codex, setCodex] = useState<string[]>([]);
  const offerCodex = allowCodex && m.engines.includes('codex');
  const engine = offerCodex ? selected : 'claude';
  useEffect(() => {
    if (pending && offerCodex) window.ark.engines.codexModels().then(setCodex, () => setCodex([]));
  }, [pending, offerCodex]);
  const models = (e: EngineId) => (e === 'claude' ? ['haiku', 'sonnet', 'opus'] : codex);
  const picked = selected === engine ? model || models(engine)[0] || '' : '';
  const options = m.engines.filter((e) => e !== 'codex' || offerCodex).flatMap((e) => models(e).map((id) => ({ value: `${e}:${id}`, label: `${ENGINE_LABEL[e]} - ${id}` })));
  const pick = (v: string) => {
    const [e, id] = [v.slice(0, v.indexOf(':')) as EngineId, v.slice(v.indexOf(':') + 1)];
    setEngine(e);
    setModel(id);
    if (!EFFORTS[e].includes(effort)) setEffort('medium');
  };
  const resets = m.resetsAt ? new Date(m.resetsAt * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : undefined;
  return (
    <Card>
      <p className="head flex items-center gap-1 leading-[22px]"><StateIcon kind="warning" className="size-2 text-muted" />{name} reached the {ENGINE_LABEL[m.engine]} {m.window ?? 'usage'} limit</p>
      <p className="text-meta text-muted">{resets ? `Resets ${resets}. ` : ''}{m.detail}</p>
      {pending ? (
        <>
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            <Select inset label="Continue with" value={`${engine}:${picked}`} placeholder="Pick a model" onChange={pick} options={options} />
            <Select inset label="Effort" value={effort} onChange={setEffort} options={EFFORTS[engine].map((e) => ({ value: e, label: `${e} effort` }))} />
          </div>
          {!offerCodex && <p className="mt-1 text-meta text-muted">A builder moves to Codex only in Full access: Codex cannot ask before it runs a command.</p>}
          <label className="mt-1.5 flex flex-col gap-0.5"><span className="text-meta text-muted">Prompt to continue with</span>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} className="control-inset min-w-0 resize-y rounded-sm border border-border bg-primary px-1.5 py-1 text-body text-neutral-light" />
          </label>
          <p className="mt-1 flex items-center gap-1 text-meta text-muted"><StateIcon kind="doc" className="size-2" /><span className="min-w-0 truncate" title={m.file}>Context: {m.file}</span>
            <button onClick={onOpen} className={`${BUTTON_INSET} ml-auto`}>Open</button>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <button onClick={() => onContinue({ engine, model: picked, effort }, prompt)} disabled={busy || !picked || !prompt.trim()} className={CTA}><StateIcon kind="start" />Continue with {picked || 'model'}</button>
            <button onClick={onWait} disabled={busy} className={BUTTON_INSET}>Wait for reset</button>
          </div>
        </>
      ) : (
        <p className="mt-1 flex items-center gap-1 text-meta text-muted"><StateIcon kind="doc" className="size-2" /><span className="min-w-0 truncate" title={m.file}>Context: {m.file}</span>
          <button onClick={onOpen} className={`${BUTTON_INSET} ml-auto`}>Open</button>
        </p>
      )}
    </Card>
  );
}
