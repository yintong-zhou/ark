import { useEffect, useState, type ReactNode } from 'react';
import { activityLabel, elapsed, type ThreadActivity } from '@shared/activity';
import type { AgentDef } from '@shared/agent-file';
import { MANAGER, type Thread } from '@shared/thread';
import { taskLine } from '@shared/thread-view';
import { useActivity } from '../hooks/useActivity';
import { StatusChip } from './Page';

/** A new clock starts locally until the main process supplies the actual start time. */
function Timer({ since, now }: { since?: number; now?: number }) {
  const [start] = useState(() => now ?? Date.now());
  const [tick, setTick] = useState(start);
  useEffect(() => {
    if (now !== undefined) return;
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [now]);
  return <span className="font-mono text-[11px] text-muted">{elapsed((now ?? tick) - (since ?? start))}</span>;
}

/** The header subscribes independently, so tool changes never redraw the transcript. */
export function ProgressRow({ thread, agents, activity, now, children }: { children?: ReactNode; thread: Thread; agents: AgentDef[]; activity?: ThreadActivity; now?: number }) {
  const speaker = thread.status === 'running' ? thread.speaking : undefined;
  const live = useActivity(thread.id);
  const current = activity ?? live;
  const mine = current?.agent === speaker ? current : undefined;
  const active = thread.status === 'running' ? !!speaker || !!mine || thread.phase === 'build' : mine?.action === 'starting';
  if (!active) return children ?? null;

  const name = speaker ? agents.find((a) => a.id === speaker)?.name ?? (speaker === MANAGER ? 'Head of Staff' : speaker) : 'Ark';
  const build = thread.phase === 'build' ? thread.build : undefined;
  const phase = build && build.phases[build.current];
  const stage = mine?.action === 'starting' ? 'Build'
    : thread.phase === 'team' ? 'Selecting team'
    : thread.phase === 'planning' ? 'Planning'
    : thread.phase === 'done' ? 'Follow-up'
    : phase?.step === 'done' ? 'Summary'
    : build ? taskLine(thread, speaker ?? '') ?? `Phase ${build.current + 1}/${build.phases.length}` : 'Build';
  const waiting = !!thread.approvals?.length;
  const label = activityLabel(mine?.action ?? (speaker ? 'thinking' : 'other'), waiting);
  return (
    <>
      <StatusChip tone={waiting ? 'warn' : 'live'}>{stage}</StatusChip>
      <span className="max-w-full truncate font-medium text-secondary" title={name}>{name}</span>
      <span className="text-text-2">{label}</span>
      <Timer key={`${thread.id}/${speaker ?? mine?.action}/${mine?.since}`} since={mine?.since} now={now} />
    </>
  );
}
