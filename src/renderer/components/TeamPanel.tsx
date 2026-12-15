import { useState } from 'react';
import { activityLabel, type ThreadActivity } from '@shared/activity';
import { agentModeOf, availableModes, modeOf, PERMISSION_LABEL, type PermissionMode } from '@shared/permissions';
import { readable } from '../errors';
import { AccessIcon, ChevronIcon } from './Icons';
import { Menu } from './Menu';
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
                  <AgentPermissions key={thread.id} thread={thread} id={id} name={alias} />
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

function AgentPermissions({ thread, id, name }: { thread: Thread; id: string; name: string }) {
  const [at, setAt] = useState<{ x: number; y: number }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const effective = agentModeOf(thread, id);
  const overrides = thread.agentPermissionModes;
  const custom = overrides && Object.hasOwn(overrides, id) ? overrides[id] : undefined;
  const label = PERMISSION_LABEL[effective];
  const hint = thread.speaking === id ? 'Changing this mode stops the current turn.' : 'Applies only to this thread.';
  const change = async (mode: PermissionMode | null) => {
    setPending(true);
    setError(undefined);
    try {
      await window.ark.threads.setAgentPermissionMode(thread.id, id, mode);
    } catch (e) {
      setError(readable(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <button type="button" disabled={pending} aria-haspopup="menu" aria-expanded={!!at}
        aria-label={`Permissions for ${name}: ${label}${custom ? '' : ' (inherited)'}`} title={hint}
        className="flex min-w-0 max-w-full items-center gap-[5px] self-start rounded-sm px-[5px] py-[3px] text-[11px] text-text-2 hover:bg-raised hover:text-secondary [&_svg]:size-[13px]"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAt({ x: rect.left, y: rect.bottom + 4 });
        }}>
        <AccessIcon mode={effective} />
        <span className="truncate">{label}{!custom ? ' · Inherited' : custom !== effective ? ' · Limited by thread' : ''}</span>
        <ChevronIcon />
      </button>
      {at && <Menu label={`Permissions for ${name}`} width={280} at={at} onClose={() => setAt(undefined)} items={[
        { label: 'Inherit', detail: `${PERMISSION_LABEL[modeOf(thread)]}. ${hint}`, checked: !custom, onClick: () => void change(null) },
        ...availableModes(thread).map((mode) => ({
          label: PERMISSION_LABEL[mode], icon: <AccessIcon mode={mode} />, checked: custom === mode, onClick: () => void change(mode),
        })),
      ]} />}
      {error && <span role="alert" className="text-meta text-warning-text">{error}</span>}
    </>
  );
}
