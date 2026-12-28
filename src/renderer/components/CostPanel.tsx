import type { AgentDef } from '@shared/agent-file';
import { estimateUsd, formatUsd, PRICES_CHECKED } from '@shared/pricing';
import { qualityReport, spendText, type QualityReport } from '@shared/quality';
import type { Thread, ThreadMessage, WindowMove } from '@shared/thread';
import { tokensBy } from '@shared/thread-view';
import { nameParts, shortModel, tok } from './glyphs';
import { InfoTip } from './InfoTip';

const ENGINES = [['codex', 'Codex'], ['claude', 'Claude']] as const;
const WINDOWS = [['fiveHour', '5h window'], ['weekly', 'Weekly']] as const;

/** A 4px meter: a filled share, or two shares side by side (what was used before, then the increase). */
function Meter({ parts, dashed = false }: { parts: { pct: number; tone: string }[]; dashed?: boolean }) {
  return (
    <div aria-hidden className={`flex h-[4px] overflow-hidden rounded-[2px] ${dashed ? 'bg-[repeating-linear-gradient(90deg,var(--color-border)_0_4px,transparent_4px_8px)]' : 'bg-bar'}`}>
      {parts.map((p, i) => <span key={i} className={`h-full ${p.tone}`} style={{ width: `${Math.max(0, Math.min(100, p.pct))}%` }} />)}
    </div>
  );
}

/** The Costs tab of the workspace panel: what the thread cost by model, how the usage limits moved, quality per phase. */
export function CostPanel({ thread, messages, agents }: { thread: Thread; messages: ThreadMessage[]; agents: AgentDef[] }) {
  const models = Object.entries(tokensBy(messages, (m) => m.model))
    .filter(([model]) => model)
    .map(([model, t]) => ({ model, t, usd: estimateUsd(model, t) }))
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
  const total = models.reduce((n, m) => n + (m.usd ?? 0), 0);
  const priced = models.some((m) => m.usd !== undefined);
  const unpriced = models.filter((m) => m.usd === undefined).map((m) => shortModel(m.model));
  const limits = ENGINES.map(([engine, label]) => ({ label, rows: WINDOWS.flatMap(([k, name]) => { const w = thread.windows?.[engine]?.[k]; return w ? [{ name, w }] : []; }) })).filter((e) => e.rows.length);
  const quality = qualityReport(messages, thread.build);
  const names = Object.fromEntries(agents.map((a) => [a.id, nameParts(a.name, a).alias]));

  return (
    <section aria-label="Costs" className="flex flex-col gap-[26px] px-[18px] pb-3 pt-[20px] leading-[normal]">
      <div className="flex flex-col gap-[6px]">
        <h3 className="section flex items-center gap-[4px]">
          Thread cost
          {priced && (
            <InfoTip label="Thread cost">
              OpenRouter reports its own costs. Other prices use public API rates as of {PRICES_CHECKED}, not what a subscription or your API
              account bills. Cache writes are counted as plain input; long-context, regional, fast-mode and discounted
              rates are not applied.
            </InfoTip>
          )}
        </h3>
        <span className="font-heading text-[36px] font-medium leading-none tracking-[-0.02em] text-secondary">{priced ? `≈ ${formatUsd(total)}` : 'n/a'}</span>
        <p className="text-meta leading-[18px] text-muted">
          {models.length === 0 ? 'No agent has answered yet.' : `${models.some((m) => m.t.costUsd !== undefined) ? 'Includes costs reported by OpenRouter.' : 'Estimated at API list prices.'}${unpriced.length ? ` ${unpriced.join(', ')} ${unpriced.length === 1 ? 'has' : 'have'} no estimate.` : ''}`}
        </p>
      </div>

      {models.length > 0 && (
        <ul className="flex flex-col gap-[14px]">
          {models.map(({ model, t, usd }, i) => (
            <li key={model} className="flex flex-col gap-[6px]">
              <span className="flex items-baseline justify-between gap-1 font-mono text-[12px] text-secondary">
                <span className="truncate" title={model}>{shortModel(model)}</span>
                {usd === undefined ? <span className="text-muted">n/a<span className="sr-only"> API estimate unavailable</span></span> : <span>{formatUsd(usd)}</span>}
              </span>
              <Meter dashed={usd === undefined} parts={usd === undefined ? [] : [{ pct: total ? (usd / total) * 100 : 0, tone: i === 0 ? 'bg-accent-ink' : 'bg-text-2' }]} />
              <span className="font-mono text-[10.5px] text-muted">{tok(t.input)} in · {tok(t.cached)} cache · {tok(t.output)} out</span>
            </li>
          ))}
        </ul>
      )}

      {limits.length > 0 && (
        <div className="flex flex-col gap-[12px] border-t border-divider pt-[20px]">
          {limits.map((e) => (
            <div key={e.label} className="flex flex-col gap-[12px]">
              <h3 className="section">{e.label} limits</h3>
              {e.rows.map(({ name, w }) => <LimitRow key={name} name={name} w={w} />)}
            </div>
          ))}
          <span className="text-[11.5px] text-muted">Including your other sessions.</span>
        </div>
      )}

      {quality && quality.phases.length > 0 && <Quality report={quality} names={names} showExecution={thread.phase !== 'planning'} />}
    </section>
  );
}

/** One usage window over the thread: the share used before it in a neutral tone, its increase in Signal. */
function LimitRow({ name, w }: { name: string; w: WindowMove }) {
  const reset = w.to < w.from; // the window reset while the thread ran: only the new reading counts
  return (
    <div className="flex flex-col gap-[6px]">
      <span className="flex justify-between gap-1 text-[12.5px] text-secondary">
        {name}
        <span className="font-mono text-[11.5px] text-text-2">{w.from}% → <span className="text-secondary">{w.to}%</span></span>
      </span>
      <Meter parts={reset ? [{ pct: w.to, tone: 'bg-accent-ink' }] : [{ pct: w.from, tone: 'bg-meter-prev' }, { pct: w.to - w.from, tone: 'bg-accent-ink' }]} />
    </div>
  );
}

const SIZE = { minor: 'minor', normal: 'normal', major: 'major' } as const;

/** Quality per task: each build phase of this cycle, its size, builder, cost and how often it was sent back. */
function Quality({ report: r, names, showExecution }: { report: QualityReport; names: Record<string, string>; showExecution: boolean }) {
  const sizes = (['minor', 'normal', 'major'] as const).filter((s) => r.bySize[s]);
  return (
    <div className="flex flex-col gap-[12px] border-t border-divider pt-[20px]">
      <h3 className="section flex items-center gap-[4px]">
        Quality per task
        <InfoTip label="Quality per task">
          <p>Each phase of this build: its size, what it cost, and how often it was sent back to the builder by the checks or the reviews.</p>
          <p>A minor phase runs its builder and code reviewer on a lighter model, never its security review; once it is sent back it runs at normal weight. A major phase runs on the strongest model.</p>
          <p>Costs are estimates at API list prices.</p>
        </InfoTip>
      </h3>
      <ol className="flex flex-col gap-[4px]">
        {r.phases.map((p, i) => {
          const meta = [
            SIZE[p.size],
            p.builder && (names[p.builder] ?? p.builder),
            p.tokens > 0 && `${tok(p.tokens)} tok`,
            p.usd > 0 && `~${formatUsd(p.usd)}${p.unpriced ? '+' : ''}`,
            p.rounds > 0 && `sent back ${p.rounds}`,
            p.findings > 0 && `${p.findings} finding${p.findings === 1 ? '' : 's'}`,
          ].filter(Boolean);
          const warn = [p.failedChecks > 0 && `${p.failedChecks} check${p.failedChecks === 1 ? '' : 's'} failed`, (p.outcome === 'blocked' || p.outcome === 'partial') && p.outcome].filter(Boolean);
          return (
            <li key={i} className="flex gap-[12px] py-1">
              <span className={`pt-[2px] font-mono text-[11px] ${p.outcome === 'running' ? 'text-accent-ink' : 'text-muted'}`}>{String(i + 1).padStart(2, '0')}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
                <span className="text-[12.5px] leading-[1.4] text-secondary">{p.title}</span>
                <span className="font-mono text-[10.5px] leading-[1.5] text-muted">
                  {meta.join(' · ')}
                  {warn.map((w) => <span key={String(w)}> · <span className="text-warning-text">{w}</span></span>)}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-col gap-[2px] font-mono text-[10.5px] leading-[1.5] text-muted">
        {showExecution && r.execution && <>{r.execution.total > 0 && <span>Requirements verified: {r.execution.verified}/{r.execution.total}</span>}<span>Attempts: {r.execution.attempts} - repeated requirement attempts: {r.execution.retries}</span><span>Recovered after failure: {r.execution.recovered}/{r.execution.failed} requirements</span></>}
        <span>Planning and coordination: {spendText(r.planning)}</span>
        {r.earlier.tokens > 0 && <span>Earlier build cycles: {spendText(r.earlier)}</span>}
        {r.after.tokens > 0 && <span>Summary and follow-ups: {spendText(r.after)}</span>}
        <span>First pass: {r.firstPass.passed}/{r.firstPass.done} done phases{r.perDone !== undefined ? ` · ${tok(r.perDone)} tok per done phase` : ''}</span>
        {sizes.length > 1 && sizes.map((s) => {
          const x = r.bySize[s]!;
          return <span key={s}>{SIZE[s]}: {x.phases} phase{x.phases === 1 ? '' : 's'} · {tok(x.tokens)} tok · first pass {x.passed}/{x.done}</span>;
        })}
        {r.flags.map((f) => <span key={f} className="text-text-2">{f}</span>)}
      </div>
    </div>
  );
}
