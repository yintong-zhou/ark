import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { AgentDef } from '@shared/agent-file';
import type { Phase, Reaction, Thread, ThreadMessage } from '@shared/thread';
import { actionable, cyclePhases, cycleReviews, decisionsOf, lastModel, reactionsOf, startsGroup } from '@shared/thread-view';
import { tokenize } from '@shared/tokens';
import { readable } from '../errors';
import { Sent, toUploads } from './Attachments';
import { AgentAvatar, Avatar } from './Avatar';
import { ApprovalCard, Cards, LimitCard, PhaseCard, PlanCard } from './Cards';
import { Composer } from './Composer';
import { nameParts, shortModel } from './glyphs';
import { ModelMark } from './Logos';
import { Markdown } from './Markdown';
import { PauseIcon, TasksIcon, ThreadIcon, StateIcon, Disclosure } from './Icons';
import { StatusChip } from './Page';
import { ProgressRow } from './ProgressRow';
import { threadProgress } from '@shared/progress';
import { Segments } from './Bar';
import { TaskBoard } from './TaskBoard';
import { ICON_BUTTON } from './ui';
import { modeOf } from '@shared/permissions';
import { canResumeOnCodex } from '@shared/roles';
import { PermissionSelect } from './PermissionSelect';
import { ThreadGit } from './ThreadGit';
import { ExecutionPanel } from './ExecutionPanel';

type Props = {
  thread: Thread;
  messages: ThreadMessage[];
  agents: AgentDef[];
  tags: string[]; // tags already used in the project, offered when the user types #
  onLink: (href: string) => void;
  onTag: (tag: string) => void; // a #tag was clicked: show the project's threads with it
};

const PHASE: Record<Phase, string> = { team: 'Team', planning: 'Planning', build: 'Build', done: 'Done' };
const AT_REST: Record<Phase, string> = {
  team: 'Choosing who works on this thread',
  planning: 'Planning with the team',
  build: 'Plan approved',
  done: 'Finished',
};

/** Messages that have already risen into place, so a remount (Tasks and back) does not play them again. */
const risen = new Set<string>();

/** Time of day, with the date when it was not today. */
const clock = (at: number) => {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
};

/** One thread: a header that says where it stands, the messages with the cards the user can act on, and the composer. */
export function ThreadView({ thread, messages, agents, tags, onTag, onLink }: Props) {
  const [text, setText] = useState('');
  const [board, setBoard] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [inflight, setInflight] = useState(0); // IPC calls awaiting main; the one-shot buttons wait for them
  const [answering, setAnswering] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // a message written while the thread is open rises into place once; history, and a message seen again after a tab switch, stays still
  const [openedAt] = useState(Date.now);
  // `animate` stays on every render: dropping it mid-fade (the next render marks the row as risen) froze it half transparent
  const arrives = (m: ThreadMessage) => ({ initial: m.at < openedAt || risen.has(`${thread.id}:${m.seq}`) ? (false as const) : { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 } });
  useEffect(() => { messages.forEach((m) => risen.add(`${thread.id}:${m.seq}`)); }, [messages, thread.id]);
  // keep the latest message and the composer in view
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length, board]);

  const name = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const card = actionable(thread, messages);
  const reactions = reactionsOf(messages);
  const decisions = decisionsOf(messages);
  const reviewApprovalPending = messages.some((m) => m.kind === 'approval' && thread.approvals?.includes(m.seq) && (m.tool === 'a build without a code review' || m.tool === 'a build without a security review'));

  /** Runs one IPC call; a refusal shows over the composer. */
  const run = async (call: () => Promise<void>) => {
    setInflight((n) => n + 1);
    try {
      setProblem(undefined);
      await call();
      return true;
    } catch (e) {
      setProblem(readable(e));
      return false;
    } finally {
      setInflight((n) => n - 1);
    }
  };
  const send = (t: string) => run(() => window.ark.threads.send(thread.id, t));
  const submit = async (files: File[]) => {
    const t = text.trim();
    setText('');
    const ok = await run(async () => window.ark.threads.send(thread.id, t, files.length ? await toUploads(files) : undefined));
    if (!ok) setText((cur) => cur || t); // keep what the user wrote
    return ok;
  };

  const progress = threadProgress(thread);
  const cancelled = thread.phase === 'done' && thread.build?.execution?.outcome === 'cancelled';
  const status = cancelled ? 'Build cancelled. Worktree retained.'
    : thread.phase === 'build' && thread.build?.execution?.uncertainWrite ? 'Inspect the interrupted operation before resuming'
    : thread.waitingOn
    ? `${name(thread.waitingOn)} is waiting for you`
    : thread.status === 'error' ? 'Something went wrong. Send a message to continue'
    : thread.status === 'idle' && thread.phase !== 'done' ? 'Paused. Send a message to continue' : AT_REST[thread.phase];
  const tone = thread.status === 'error' || thread.waitingOn ? 'warn' : 'idle';
  const chip = cancelled ? 'Cancelled' : thread.status === 'error' ? `${PHASE[thread.phase]} interrupted` : thread.waitingOn ? 'Your turn' : PHASE[thread.phase];

  // Only these kinds are drawn, so a kind added later stays hidden until it gets a card. A reaction sits under its
  // message and a decision shows on its approval card.
  const shown = messages.filter((m) => m.kind === 'user' || m.kind === 'agent' || m.kind === 'note' || m.kind === 'phase' || m.kind === 'approval' || m.kind === 'limit');
  // system notices are not messages: they are grouped in one log under the feed
  const rows = shown.map((m, i) => ({ m, first: startsGroup(shown[i - 1], m) })).filter(({ m }) => m.kind !== 'note');
  const notes = shown.filter((m): m is Extract<ThreadMessage, { kind: 'note' }> => m.kind === 'note');

  return (
    <>
      {/* The header: the title, then a status chip and one line on where the thread stands, then the progress by phase. */}
      <header className="drag flex shrink-0 flex-col gap-[14px] border-b border-divider px-2 pb-2 pt-[18px] lg:px-[32px]">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-[6px]">
            <h1 className="text-title [text-wrap:pretty]">{thread.title}</h1>
            <div className="flex flex-wrap items-center gap-1 text-[12.5px]">
              <ProgressRow thread={thread} agents={agents}>
                <StatusChip tone={tone}>{chip}</StatusChip>
                <span className="text-text-2">{status}</span>
              </ProgressRow>
            </div>
          </div>
          <div className="no-drag flex shrink-0 items-center gap-[6px]">
            <button className="control-key inline-flex h-[34px] items-center gap-1 rounded-sm bg-surface px-1.5 text-[12.5px] text-secondary hover:border-border-strong [&_svg]:size-[14px]" aria-label={board ? 'Conversation' : `Tasks (${thread.tasks?.length ?? 0})`} title={board ? 'Conversation' : 'Task board'} aria-pressed={board} onClick={() => setBoard(!board)}>
              {board ? <ThreadIcon /> : <TasksIcon />}
              {board ? 'Conversation' : <>Tasks <span className="font-mono text-text-2">{thread.tasks?.length ?? 0}</span></>}
            </button>
          </div>
        </div>
        {progress && (
          <div className="flex items-center gap-[14px]">
            <div className="min-w-0 flex-1"><Segments total={progress.total} pct={progress.pct} label={`Thread progress: ${progress.label}`} /></div>
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-text-2">{/requirement/.test(progress.label) ? 'VERIFIED' : /task/.test(progress.label) ? 'TASKS' : 'BUILT'} {progress.done}/{progress.total} · {progress.pct}%</span>
          </div>
        )}
      </header>

      {board ?<TaskBoard thread={thread} agents={agents} /> : <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
       {/* mt-auto: a short thread sits on the composer, like a chat; a long one scrolls as usual */}
       <div className="mx-auto mt-auto w-full max-w-[820px] px-2 pb-[24px] pt-[28px] lg:px-[32px]">
        <ol className="flex flex-col">
          {rows.map(({ m, first }) => {
            if (m.kind === 'phase') {
              const phases = cyclePhases(thread.build, m.cycle);
              const phase = phases?.[m.index];
              return phase && (
                <motion.li key={m.seq} {...arrives(m)} className="mt-[26px] pl-[46px] first:mt-0">
                  <PhaseCard phase={phase} index={m.index} total={phases.length} builder={phase.builder ? ((p) => (p.role ? `${p.alias} · ${p.role}` : p.alias))(nameParts(name(phase.builder), agents.find((a) => a.id === phase.builder))) : undefined} reviews={cycleReviews(thread.build, m.cycle)} execution={(m.cycle ?? 1) === (thread.build?.cycle ?? 1) ? thread.build?.execution : thread.build?.previous?.[(m.cycle ?? 1) - 1]?.execution} />
                </motion.li>
              );
            }
            if (m.kind === 'approval') {
              return (
                <motion.li key={m.seq} {...arrives(m)} className="mt-[26px] pl-[46px] first:mt-0">
                  <ApprovalCard
                    m={m}
                    name={name(m.agent)}
                    pending={thread.approvals?.includes(m.seq) ?? false}
                    decision={decisions.get(m.seq)}
                    busy={answering}
                    answer={(allow) => { setAnswering(true); void run(() => window.ark.threads.answer(thread.id, m.seq, allow)).finally(() => setAnswering(false)); }}
                  />
                </motion.li>
              );
            }
            if (m.kind === 'limit') {
              const busy = (fn: () => Promise<void>) => { setAnswering(true); void run(fn).finally(() => setAnswering(false)); };
              return (
                <motion.li key={m.seq} {...arrives(m)} className="mt-[26px] pl-[46px] first:mt-0">
                  <LimitCard
                    m={m}
                    allowCodex={canResumeOnCodex(thread, m.agent)}
                    name={name(m.agent)}
                    pending={thread.limitCard === m.seq}
                    busy={answering}
                    onContinue={(choice, prompt) => busy(() => window.ark.threads.continueAfterLimit(thread.id, m.seq, choice, prompt))}
                    onWait={() => busy(() => window.ark.threads.waitForLimit(thread.id, m.seq))}
                    onOpen={() => void run(() => window.ark.threads.openLimitNotes(thread.id, m.seq))}
                  />
                </motion.li>
              );
            }
            const mine = card?.seq === m.seq;
            const you = m.kind === 'user';
            const author = m.kind === 'agent' ? name(m.agent) : 'You';
            const parts = m.kind === 'agent' ? nameParts(author, agents.find((a) => a.id === m.agent)) : { alias: 'You' };
            const model = m.kind === 'agent' ? m.model || lastModel(messages, m.agent) : undefined;
            const mood = m.kind === 'agent' ? reactions.get(m.seq) : undefined;
            const actions = m.kind === 'agent' && <Mood current={mood} react={(e) => run(() => window.ark.threads.react(thread.id, m.seq, e))} />;
            return (
              <motion.li key={m.seq} {...arrives(m)} className={`group relative flex gap-[14px] ${first ? 'mt-[26px] first:mt-0' : 'mt-1'}`}>
                {mine && <span aria-hidden className="absolute inset-y-0 -left-2 w-[2px] bg-accent-ink" />}
                <div className="w-4 shrink-0">
                  {first ? (
                    you ? <Avatar text="You" you /> : <AgentAvatar agent={m.kind === 'agent' ? agents.find((a) => a.id === m.agent) : undefined} name={author} live={thread.speaking === (m.kind === 'agent' ? m.agent : '')} />
                  ) : (
                    <time dateTime={new Date(m.at).toISOString()} className="block whitespace-nowrap text-right font-mono text-[10px] leading-[23px] text-muted opacity-0 group-hover:opacity-100">
                      {new Date(m.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                    </time>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  {first && (
                    <div className="mb-1 flex flex-wrap items-baseline gap-1">
                      <span className="min-w-0 max-w-full truncate font-semibold text-secondary" title={parts.alias}>{parts.alias}</span>
                      {parts.role && <span className="min-w-0 max-w-full truncate text-[13px] text-muted" title={parts.role}>{parts.role}</span>}
                      <time dateTime={new Date(m.at).toISOString()} className="shrink-0 whitespace-nowrap font-mono text-[11px] text-muted">{clock(m.at)}</time>
                      {actions && (
                        <span className="ml-auto inline-flex max-w-full items-center gap-1 self-center">
                          {model && (
                            <span className="inline-flex min-w-0 items-center gap-[4px] rounded-full border border-border px-1 py-[2px] font-mono text-[10.5px] leading-[14px] text-text-2" title={model}>
                              <ModelMark model={model} />
                              <span className="truncate">{m.kind === 'agent' && m.engine ? `${m.engine} · ` : ''}{shortModel(model)}</span>
                            </span>
                          )}
                          {actions}
                        </span>
                      )}
                    </div>
                  )}
                  {m.kind === 'agent' && m.control?.kind === 'plan' ? (
                    <PlanCard onLink={onLink} text={m.text} active={mine} pending={inflight > 0} name={name} roles={thread.roles} requirements={m.control.requirements} ask={modeOf(thread) === 'ask'} start={(maxUsd) => { void run(() => window.ark.threads.startDeveloper(thread.id, maxUsd)); }} />
                  ) : (
                    m.text && <Body text={m.text} agents={agents} onTag={onTag} onLink={onLink} />
                  )}
                  {m.kind === 'user' && m.attachments && <Sent threadId={thread.id} list={m.attachments} />}
                  {!cancelled && m.kind === 'agent' && m.control?.kind === 'git' && mine && <ThreadGit thread={thread} onProblem={setProblem} requested={m.control.action} />}
                  {m.kind === 'agent' && m.control && (
                    <Cards
                      control={m.control}
                      name={name}
                      agents={agents}
                      active={mine}
                      pending={inflight > 0}
                      send={send}
                      approve={(ids) => run(() => window.ark.threads.approveTeam(thread.id, ids))}
                    />
                  )}
                  {mood && (
                    <div className="mt-1">
                      <span className="inline-flex h-[28px] items-center gap-[6px] rounded-full border border-border-strong bg-surface px-[10px] font-mono text-[11px] text-secondary">
                        <StateIcon kind={mood === '👍' ? 'good' : 'bad'} className="size-[14px]" />
                        <span>1</span>
                        <span className="sr-only">{mood === '👍' ? 'You marked this as a good answer' : 'You marked this as a bad answer'}</span>
                      </span>
                    </div>
                  )}
                </div>
                {!first && actions}
              </motion.li>
            );
          })}
        </ol>
        {notes.length > 0 && <SystemLog notes={notes} failed={thread.status === 'error'} />}
        <ExecutionPanel thread={thread} pending={inflight > 0} action={(kind, id) => { void run(() => window.ark.threads.execution(thread.id, kind, id)); }} />
        <div ref={end} />
       </div>
      </div>}

      {/* The branch's final Git actions, once a build finished; a new cycle shows them blocked. */}
      {thread.build && !thread.build.removed && thread.build.execution?.outcome !== 'cancelled' && (thread.phase === 'done' || thread.phase === 'planning') && <ThreadGit thread={thread} onProblem={setProblem} />}
      <Composer
        label="Message the thread"
        placeholder="Message the team"
        value={text}
        onChange={setText}
        onSubmit={submit}
        attach
        tools={
          <PermissionSelect
            value={modeOf(thread)}
            disabled={inflight > 0 && !reviewApprovalPending}
            note={thread.status === 'running' ? 'Changing permissions pauses the team.' : undefined}
            onChange={(mode) => void run(() => window.ark.threads.setPermissionMode(thread.id, mode))}
          />
        }
        mentions={thread.team.map((id) => ({ id, name: name(id), avatar: agents.find((a) => a.id === id)?.avatar }))}
        tags={tags}
        problem={problem}
        extra={
          (thread.status === 'running' || reviewApprovalPending) && (
            <button onClick={() => void run(() => window.ark.threads.pause(thread.id))} aria-label="Pause" title="Pause the turn" className={ICON_BUTTON}>
              <PauseIcon />
            </button>
          )
        }
      />
    </>
  );
}

/** Message text; an @mention reads as a chip with the agent's name, a #tag as a chip that filters the threads. */
function Body({ text, agents, onTag, onLink }: { text: string; agents: AgentDef[]; onTag: (tag: string) => void; onLink: (href: string) => void }) {
  const leaf = (run: string) =>
    tokenize(run).map((t, i) => {
      if (t.kind === 'text') return t.text;
      if (t.kind === 'mention') {
        return <span key={i} className="text-accent-ink">@{agents.find((a) => a.id === t.id)?.name ?? t.id}</span>;
      }
      return (
        <button key={i} type="button" onClick={() => onTag(t.tag)} className="text-accent-ink hover:underline">
          #{t.tag}
        </button>
      );
    });
  return <Markdown text={text} leaf={leaf} onLink={onLink} />;
}

/** Keep the same space on hover and keyboard focus, including for grouped replies. */
function Mood({ current, react }: { current: Reaction | undefined; react: (e: Reaction) => void }) {
  return (
    <span className="inline-flex shrink-0 self-start rounded-sm bg-surface p-[2px] opacity-0 focus-within:opacity-100 group-hover:opacity-100">
      {(['👍', '👎'] as const).map((e) => (
        <button
          key={e}
          onClick={() => current !== e && react(e)}
          aria-pressed={current === e}
          aria-label={e === '👍' ? 'Good answer' : 'Bad answer'}
          className={`flex size-3 items-center justify-center rounded-xs ${current === e ? 'bg-raised text-secondary' : 'text-muted hover:bg-raised hover:text-secondary'}`}
        >
          <StateIcon kind={e === '👍' ? 'good' : 'bad'} className="size-[14px]" />
        </button>
      ))}
    </span>
  );
}

/** The thread's system notices (missing plugins, runtimes, interruptions) in one collapsible mono log on the Rail tone. */
function SystemLog({ notes, failed }: { notes: { seq: number; at: number; text: string }[]; failed: boolean }) {
  const [open, setOpen] = useState(failed);
  return (
    <div className="flex flex-col gap-[6px] pl-[46px] pt-[26px]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-ml-1 inline-flex h-[28px] items-center gap-1 self-start rounded-[6px] px-1 font-mono text-[11px] uppercase tracking-[0.06em] text-text-2 hover:bg-raised hover:text-secondary">
        <Disclosure open={open} className="size-[12px]" />
        System log · {notes.length}
        {failed && <span aria-hidden className="size-[6px] rounded-full bg-warning" />}
      </button>
      {open && (
        <ul className="flex max-h-[240px] flex-col gap-[7px] overflow-y-auto rounded-sm border border-bar bg-primary px-[12px] py-[10px] font-mono text-[11.5px] leading-[1.5] text-muted">
          {notes.map((n, i) => (
            <li key={n.seq} className={`flex gap-[10px] whitespace-pre-wrap break-words ${failed && i === notes.length - 1 ? 'text-warning-text' : ''}`}>
              <time dateTime={new Date(n.at).toISOString()} className={`shrink-0 ${failed && i === notes.length - 1 ? 'opacity-70' : 'text-faint'}`}>{new Date(n.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
              <span className="min-w-0">{n.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
