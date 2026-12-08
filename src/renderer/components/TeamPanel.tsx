import { activityLabel, type ThreadActivity } from '@shared/activity';
import type { AgentDef } from '@shared/agent-file';
import { MANAGER, type Thread, type ThreadMessage } from '@shared/thread';
import { agentState, lastModel, taskLine, tokensByAgent, type AgentState } from '@shared/thread-view';
import { useActivity } from '../hooks/useActivity';
import { roleLabels } from '@shared/roles';
import { AgentAvatar } from './Avatar';
import { nameParts, shortModel, tok } from './glyphs';
import { Presence } from './Shell';

const PRESENCE = { working: 'speaking', waiting: 'waiting', done: 'done', standby: 'standby' } as const satisfies Record<AgentState, string>;

/**
 * The Team tab of the workspace panel: the Head of Staff, then the team. Each row: avatar, name and role, model,
 * input tokens and presence, over a 2px bar with the agent's share of the input (the biggest reads full).
 * The agent at work sits on a Surface row and reads LIVE in Signal.
 */
export function TeamPanel({ thread, messages, agents, activity }: { thread: Thread; messages: ThreadMessage[]; agents: AgentDef[]; activity?: ThreadActivity }) {
  const live = useActivity(thread.id);
  const current = activity ?? live;
  const tokens = tokensByAgent(messages);
  const ids = thread.phase === 'team' ? [MANAGER] : thread.team; // the team is picked after the first proposal
  const most = Math.max(0, ...ids.map((id) => tokens[id]?.input ?? 0));
  const groups = [
    { title: 'Head of Staff', ids: ids.filter((id) => id === MANAGER), split: false },
    { title: `Team · ${ids.filter((id) => id !== MANAGER).length}`, ids: ids.filter((id) => id !== MANAGER), split: true },
  ].filter((g) => g.ids.length > 0);

  return (
    <section aria-label="Team" className="flex flex-col px-1 pb-[20px] pt-1 leading-[normal]">
      {groups.map((g) => (
        <section key={g.title}>
          <h3 className={`section flex justify-between px-[10px] pb-1 ${g.split ? 'pt-[18px]' : 'pt-[14px]'}`}>
            <span>{g.title}</span>
            {g.split && <span>Token in</span>}
          </h3>
          <ul>
            {g.ids.map((id) => {
              const agent = agents.find((a) => a.id === id);
              const { alias, role } = nameParts(agent?.name ?? id, agent);
              const assignment = thread.assignments?.[id];
              const model = assignment?.model ?? lastModel(messages, id); // same source as the engine icon
              const state = agentState(thread, messages, id);
              const working = state === 'working';
              const task = working ? taskLine(thread, id) : undefined;
              const doing = working ? activityLabel((current?.agent === id ? current.action : undefined) ?? 'thinking', (thread.approvals?.length ?? 0) > 0) : undefined;
              const input = tokens[id]?.input ?? 0;
              const meta = [...(model ? [...(assignment ? [assignment.engine] : []), shortModel(model)] : []), ...roleLabels(thread.roles, id).map((d) => d.toLowerCase())];
              return (
                <li key={id} className={`flex flex-col gap-[9px] rounded-md border p-[10px] ${working ? 'border-border bg-surface' : 'border-transparent'}`}>
                  <div className="flex items-center gap-[12px]">
                    <AgentAvatar agent={agent} name={agent?.name ?? id} size={40} live={working} />
                    <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                      <span className="truncate text-[13.5px] font-medium text-secondary" title={agent?.name ?? id}>
                        <span>{alias}</span>
                        {role && <span className="font-normal text-muted"> · {role}</span>}
                      </span>
                      {doing && <span className="truncate text-meta text-text-2">{[doing, task].filter(Boolean).join(' - ')}</span>}
                      {meta.length > 0 && (
                        // each part stays whole: a narrow panel moves it to the next line instead of cutting a word
                        <span className="flex flex-wrap gap-x-[5px] font-mono text-[10.5px] text-muted" title={model}>
                          {meta.map((part, i) => <span key={part} className="whitespace-nowrap">{part}{i < meta.length - 1 && ' ·'}</span>)}
                        </span>
                      )}
                    </div>
                    <span className={`shrink-0 font-mono text-[11px] ${working ? 'text-accent-ink' : 'text-text-2'}`}>{working ? 'LIVE' : input ? tok(input) : ''}</span>
                    <Presence state={PRESENCE[state]} />
                  </div>
                  <div aria-hidden className="h-[2px] overflow-hidden rounded-[2px] bg-bar">
                    <div className={`h-full rounded-[2px] ${working ? 'bg-accent-ink' : 'bg-decor'}`} style={{ width: `${most ? (input / most) * 100 : 0}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}
