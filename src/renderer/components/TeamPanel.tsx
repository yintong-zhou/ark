import { StateIcon } from './Icons';
import { activityLabel, type ThreadActivity } from '@shared/activity';
import type { AgentDef } from '@shared/agent-file';
import { MANAGER, type Thread, type ThreadMessage } from '@shared/thread';
import { agentState, lastModel, taskLine, tokensBy, tokensByAgent, windowLines, type AgentState } from '@shared/thread-view';
import { useActivity } from '../hooks/useActivity';
import { roleLabels } from '@shared/roles';
import { estimateUsd, formatUsd, PRICES_CHECKED } from '@shared/pricing';
import { AgentAvatar } from './Avatar';
import { shortModel } from './glyphs';
import { ModelMark } from './Logos';
import { Presence } from './Shell';
import { TokenLine } from './TokenLine';
import { InfoTip } from './InfoTip';
import { qualityReport, spendText, type QualityReport } from '@shared/quality';

const SIZE = { minor: 'Minor', normal: 'Normal', major: 'Major' } as const;
const OUTCOME = { done: 'done', blocked: 'blocked', running: 'in progress', pending: 'to do' } as const;

/** What each build phase of the current cycle cost, next to how it went. */
function QualitySection({ report: r, names }: { report: QualityReport; names: Record<string, string> }) {
  const sizes = (['minor', 'normal', 'major'] as const).filter((s) => r.bySize[s]);
  return (
    <section aria-label="Quality and tokens" className="shrink-0 border-t border-divider pb-1">
      <h3 className="section flex items-center gap-[4px] px-2 pb-[4px] pt-2 font-body font-normal text-muted">
        Quality and tokens
        <InfoTip label="Quality and tokens">
          <p>Each phase of this build: its size, what it cost, and how often it was sent back to the builder by the checks or the reviews.</p>
          <p>A minor phase runs its builder and code reviewer on a lighter model, never its security review; once it is sent back it runs at normal weight. A major phase runs on the strongest model.</p>
          <p>Costs are estimates at API list prices.</p>
        </InfoTip>
      </h3>
      <ul>
        {r.phases.map((p, i) => (
          <li key={i} className="flex flex-col px-2 py-[4px] text-meta">
            <span className="truncate text-secondary" title={p.title}>{i + 1}. {p.title}</span>
            <span className="text-muted">
              {SIZE[p.size]}{p.builder ? ` - ${names[p.builder] ?? p.builder}` : ''} - {OUTCOME[p.outcome]}
            </span>
            <span className="text-muted">
              {spendText(p)} - sent back {p.rounds}, {p.findings} finding{p.findings === 1 ? '' : 's'}{p.failedChecks ? `, checks failed ${p.failedChecks}` : ''}
            </span>
          </li>
        ))}
      </ul>
      <div className="px-2 pt-[4px] text-meta text-muted">
        <div>Planning and coordination: {spendText(r.planning)}</div>
        {r.earlier.tokens > 0 && <div>Earlier build cycles: {spendText(r.earlier)}</div>}
        {r.after.tokens > 0 && <div>Summary and follow-ups: {spendText(r.after)}</div>}
        <div>First pass: {r.firstPass.passed}/{r.firstPass.done} done phases{r.perDone !== undefined ? ` - ${spendText({ tokens: r.perDone, usd: 0, unpriced: false })} per done phase` : ''}</div>
        {sizes.length > 1 && sizes.map((s) => {
          const x = r.bySize[s]!;
          return <div key={s}>{SIZE[s]}: {x.phases} phase{x.phases === 1 ? '' : 's'}, {spendText({ tokens: x.tokens, usd: 0, unpriced: false })}, first pass {x.passed}/{x.done}</div>;
        })}
        {r.flags.map((f) => <div key={f} className="text-secondary">{f}</div>)}
      </div>
    </section>
  );
}

const PRESENCE = { working: 'speaking', waiting: 'waiting', done: 'done', standby: 'standby' } as const satisfies Record<AgentState, string>;

/** Team details inside the shared workspace column: roles, presence and usage. */
export function TeamPanel({ thread, messages, agents, activity }: { thread: Thread; messages: ThreadMessage[]; agents: AgentDef[]; activity?: ThreadActivity }) {
  const live = useActivity(thread.id);
  const current = activity ?? live;
  const tokens = tokensByAgent(messages);
  const byModel = Object.entries(tokensBy(messages, (m) => m.model))
    .filter(([model]) => model)
    .map(([model, t]) => [model, t, estimateUsd(model, t)] as const);
  const windows = windowLines(thread.windows);
  const quality = qualityReport(messages, thread.build);
  const names = Object.fromEntries(agents.map((a) => [a.id, a.name]));
  const ids = thread.phase === 'team' ? [MANAGER] : thread.team; // the team is picked after the first proposal
  const groups = [
    { title: 'Head of Staff', icon: 'idea' as const, ids: ids.filter((id) => id === MANAGER) },
    { title: 'Team', icon: 'team' as const, ids: ids.filter((id) => id !== MANAGER) },
  ].filter((g) => g.ids.length > 0);

  return (
    <section aria-label="Team" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className="section flex items-center gap-[4px] px-2 pb-[4px] pt-2 font-body font-normal text-muted"><StateIcon kind={g.icon} className="size-[14px]" />{g.title} - {g.ids.length}</h3>
            <ul>
              {g.ids.map((id) => {
                const name = agents.find((a) => a.id === id)?.name ?? id;
                const assignment = thread.assignments?.[id];
                const model = assignment?.model ?? lastModel(messages, id); // same source as the engine icon
                const state = agentState(thread, messages, id);
                const task = state === 'working' ? taskLine(thread, id) : undefined;
                const doing = state === 'working' ? activityLabel((current?.agent === id ? current.action : undefined) ?? 'thinking', (thread.approvals?.length ?? 0) > 0) : undefined;
                return (
                  <li key={id} className="relative flex items-center gap-1 px-2 py-1">
                    {state === 'waiting' && <span aria-hidden className="absolute inset-y-0 left-0 w-[2px] bg-accent" />}
                    <AgentAvatar agent={agents.find((a) => a.id === id)} name={name} size={32} />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="head truncate leading-[22px]">{name}</span>
                      {doing && <span className="truncate text-meta text-secondary">{[doing, task].filter(Boolean).join(' - ')}</span>}
                      {roleLabels(thread.roles, id).length > 0 && <span className="text-meta text-muted">{roleLabels(thread.roles, id).join(', ')}</span>}
                      {model && (
                        <span className="flex items-center gap-[4px] truncate text-meta text-muted" title={model}>
                          <ModelMark model={model} />
                          {assignment ? `${assignment.engine === 'codex' ? 'Codex' : 'Claude'} / ` : ''}{shortModel(model)}
                        </span>
                      )}
                      {tokens[id] && <TokenLine tokens={tokens[id]} />}
                    </div>
                    <Presence state={PRESENCE[state]} />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {/* inside the scrolling list: a long plan must not squeeze the team */}
        {quality && quality.phases.length > 0 && <QualitySection report={quality} names={names} />}
      </div>
      {byModel.length > 0 && (
        <section className="shrink-0 border-t border-divider pb-1">
          <h3 className="section flex items-center gap-[4px] px-2 pb-[4px] pt-2 font-body font-normal text-muted">
            Thread cost
            {byModel.some(([, , usd]) => usd !== undefined) && (
              <InfoTip label="Thread cost">
                Estimated at standard public API list prices as of {PRICES_CHECKED}, not what a subscription or your API
                account bills. Cache writes are counted as plain input; long-context, regional, fast-mode and discounted
                rates are not applied.
              </InfoTip>
            )}
          </h3>
          <ul>
            {byModel.map(([model, t, usd]) => (
              <li key={model} className="flex flex-col px-2 py-[4px]">
                <span className="flex items-center gap-[4px] truncate text-meta text-muted" title={model}>
                  <ModelMark model={model} />
                  {shortModel(model)}
                </span>
                <TokenLine tokens={t} />
                <span className="text-meta text-muted">
                  {usd === undefined ? 'API estimate unavailable' : `About ${formatUsd(usd)} at standard API list prices (estimate)`}
                </span>
              </li>
            ))}
          </ul>
          {windows.length > 0 && (
            <div className="px-2 pt-[4px] text-meta text-muted">
              {windows.map((w) => <div key={w}>{w}</div>)}
              <div>Including your other sessions</div>
            </div>
          )}
        </section>
      )}
    </section>
  );
}
