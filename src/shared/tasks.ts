import { AGENT_ID_RE } from './agent-file';
import { MANAGER, type BoardOp, type Build, type PhaseStep, type TaskInput, type TaskStatus, type Thread, type ThreadTask } from './thread';

export const TASK_LABELS = { todo: 'To do', doing: 'In progress', blocked: 'Blocked', done: 'Done' } as const;
export const TASK_MAX = 100;
export const BOARD_OPS_MAX = 20;
const TITLE_MAX = 200;
const NOTE_MAX = 300;
const SHORT = 8; // a card's short id, as agents see and quote it
const MIN_REF = 4;

const isStatus = (v: unknown): v is TaskStatus => typeof v === 'string' && v in TASK_LABELS;
function title(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.length > TITLE_MAX || v.includes('\0')) throw new Error(`Task title must be 1 to ${TITLE_MAX} characters`);
  return v.trim();
}
function note(v: unknown): string {
  if (typeof v !== 'string' || v.length > NOTE_MAX || v.includes('\0')) throw new Error(`Task note must be at most ${NOTE_MAX} characters`);
  return v.trim();
}
function agentId(v: unknown): string {
  if (typeof v !== 'string' || !AGENT_ID_RE.test(v)) throw new Error('Invalid task agent');
  return v;
}

/** Validate the entire card at the IPC boundary; assignments are checked against the thread in main. */
export function taskInput(value: unknown): TaskInput {
  if (!value || typeof value !== 'object') throw new Error('Invalid task');
  const { title: t, status, agent, note: n } = value as Record<string, unknown>;
  const name = title(t);
  if (!isStatus(status)) throw new Error('Invalid task status');
  const text = n === undefined ? '' : note(n);
  return { title: name, status, ...(agent === undefined ? {} : { agent: agentId(agent) }), ...(text && { note: text }) };
}

/** The board edits an agent put in its ark block: 1 to BOARD_OPS_MAX, each one `add` or `set`. */
export function boardOps(value: unknown): BoardOp[] {
  if (!Array.isArray(value) || !value.length || value.length > BOARD_OPS_MAX) throw new Error(`board must list 1 to ${BOARD_OPS_MAX} edits`);
  return value.map((raw): BoardOp => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('each board edit must be an object');
    const o = raw as Record<string, unknown>;
    if ((o.add === undefined) === (o.set === undefined)) throw new Error('each board edit needs exactly one of add or set');
    if (o.status !== undefined && !isStatus(o.status)) throw new Error('board status must be todo, doing, blocked or done');
    const rest = {
      ...(o.status !== undefined && { status: o.status as TaskStatus }),
      ...(o.agent !== undefined && { agent: agentId(o.agent) }),
      ...(o.note !== undefined && { note: note(o.note) }),
    };
    if (o.add !== undefined) return { add: title(o.add), ...rest };
    if (typeof o.set !== 'string' || o.set.length < MIN_REF) throw new Error('set needs a card id');
    return { set: o.set, ...(o.title !== undefined && { title: title(o.title) }), ...rest };
  });
}

/** The card with its times: created once, started the first time it is In progress, done each time it is completed. */
export function stamp(prev: ThreadTask | undefined, next: TaskInput, id: string, by: string, now: number): ThreadTask {
  const doneAt = next.status === 'done' ? (prev?.status === 'done' ? prev.doneAt : now) : undefined;
  const startedAt = prev?.startedAt ?? (next.status === 'doing' ? now : undefined);
  return {
    ...next, id, by,
    createdAt: prev?.createdAt ?? now,
    ...(startedAt !== undefined && { startedAt }),
    ...(doneAt !== undefined && { doneAt }),
    ...(prev?.phase && { phase: prev.phase }),
  };
}

const PHASE_NOTE: Record<PhaseStep, string> = { develop: 'Building', review: 'In code review', security: 'In security review', blocked: 'Blocked: waiting for your reply', done: 'Built' };

/**
 * Keeps one card per phase of the running build in step with it, since nobody edits the board during a build. A card
 * with the phase's title is adopted; otherwise Ark adds one (while the board has room). Cards change only when their
 * status, note or builder does, so calling this on every save stamps nothing new.
 */
export function syncPhaseCards(tasks: ThreadTask[], b: Build, o: { now: number; newId: () => string }): ThreadTask[] {
  const cycle = b.cycle ?? 1;
  let next = tasks;
  b.phases.forEach((p, i) => {
    const key = `${cycle}:${i}`;
    const title = `Phase ${i + 1}: ${p.title}`.slice(0, TITLE_MAX); // the plan, written by an agent, sets no length
    const same = (t: ThreadTask) => !t.phase && [title, p.title].some((x) => x.toLowerCase() === t.title.trim().toLowerCase());
    const prev = next.find((t) => t.phase === key) ?? next.find(same);
    if (!prev && next.length >= TASK_MAX) return;
    const requirements = b.execution?.requirements.filter((r) => r.phase === i + 1 && r.status !== 'superseded');
    const incomplete = requirements?.some((r) => r.status !== 'verified');
    const stopped = b.execution && ['blocked', 'partial', 'cancelled'].includes(b.execution.outcome);
    const cancelled = b.execution?.outcome === 'cancelled' && i === b.current;
    const blocked = cancelled || requirements?.some((r) => r.status === 'blocked') || (stopped && i === b.current && incomplete) || (p.step === 'done' && incomplete);
    const status: TaskStatus = blocked ? 'blocked' : p.step === 'done' && !incomplete ? 'done' : p.step === 'blocked' ? 'blocked' : i === b.current ? 'doing' : 'todo';
    const note = cancelled ? 'Cancelled' : blocked ? `Partial: ${requirements?.filter((r) => r.status === 'verified').length ?? 0}/${requirements?.length ?? 0} requirements verified` : status === 'todo' ? prev?.note : p.rounds && p.step === 'develop' ? `Fixing findings, round ${p.rounds + 1}` : p.step === 'done' && incomplete ? 'Awaiting requirement evidence' : PHASE_NOTE[p.step];
    const agent = p.builder ?? prev?.agent;
    if (prev?.phase === key && prev.status === status && prev.note === note && prev.agent === agent) return;
    const card = { ...stamp(prev, { title: prev?.title ?? title, status, ...(agent && { agent }), ...(note && { note }) }, prev?.id ?? o.newId(), 'ark', o.now), phase: key };
    next = prev ? next.map((t) => (t.id === prev.id ? card : t)) : [...next, card];
  });
  return next;
}

export const shortId = (id: string) => id.slice(0, SHORT);

const span = (ms: number) => {
  const m = Math.floor(Math.max(0, ms) / 60_000);
  return m < 1 ? 'under 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
/** How long a card has been going or took; nothing for a card that never started. */
export function taskTiming(t: ThreadTask, now: number): string | undefined {
  if (t.startedAt === undefined) return undefined;
  if (t.status === 'done') return t.doneAt === undefined ? undefined : `Done in ${span(t.doneAt - t.startedAt)}`;
  return t.status === 'doing' ? `In progress for ${span(now - t.startedAt)}` : `Started ${span(now - t.startedAt)} ago`;
}

/** Only the Head of Staff and the planner edit the board, once the team exists; everyone else reads it. */
export const canEditBoard = (t: Pick<Thread, 'phase' | 'roles'>, agent: string) =>
  t.phase !== 'team' && (agent === MANAGER || agent === t.roles?.planner);

/**
 * Apply an editor agent's edits to a board. Valid edits go in; each rejected one is reported, so the agent learns it on
 * its next turn. `canAssign` says whether an agent id is on the thread's team.
 */
export function applyBoard(tasks: ThreadTask[], ops: BoardOp[], o: { by: string; now: number; newId: () => string; canAssign: (agent: string) => boolean }): { tasks: ThreadTask[]; applied: string[]; problems: string[] } {
  let next = tasks;
  const applied: string[] = [];
  const problems: string[] = [];
  for (const op of ops) {
    const label = 'add' in op ? op.add : op.set;
    if (op.agent !== undefined && !o.canAssign(op.agent)) { problems.push(`${label}: ${op.agent} is not on this team`); continue; }
    if ('add' in op) {
      if (next.length >= TASK_MAX) { problems.push(`${label}: the board is full (${TASK_MAX} cards)`); continue; }
      const card = stamp(undefined, { title: op.add, status: op.status ?? 'todo', ...(op.agent && { agent: op.agent }), ...(op.note && { note: op.note }) }, o.newId(), o.by, o.now);
      next = [...next, card];
      applied.push(`added "${card.title}" (${TASK_LABELS[card.status]})`);
      continue;
    }
    const hits = next.filter((t) => t.id.startsWith(op.set));
    if (hits.length !== 1) { problems.push(`${op.set}: ${hits.length ? 'ambiguous card id' : 'unknown card id'}`); continue; }
    const prev = hits[0];
    const merged: TaskInput = {
      title: op.title ?? prev.title, status: op.status ?? prev.status,
      ...((op.agent ?? prev.agent) && { agent: op.agent ?? prev.agent }),
      ...((op.note !== undefined ? op.note : prev.note) && { note: op.note !== undefined ? op.note : prev.note }),
    };
    const card = stamp(prev, merged, prev.id, o.by, o.now);
    next = next.map((t) => (t.id === prev.id ? card : t));
    applied.push(op.status && op.status !== prev.status ? `moved "${card.title}" to ${TASK_LABELS[card.status]}` : `updated "${card.title}"`);
  }
  return { tasks: next, applied, problems };
}

const EDIT = `You lead this board. You may change it by adding "board" to your ark block (beside your usual field, or alone): {"board":[{"add":"<title>","status":"todo|doing|blocked|done","agent":"<username>","note":"<one line>"},{"set":"<card id>","status":"done","note":"<where it stands>"}]}. Up to ${BOARD_OPS_MAX} edits; add or set only, never delete. Keep it true: move a card when the work moves, and say in "note" what is blocking it or what is left. Once the build starts Ark adds and moves one card per phase itself: do not add cards for the phases. Blocked is only for work that cannot go on; a manual check for the user is a To do card. The user and the other agents read this board to see progress.`;

/** Included on every turn, including fresh build sessions and sessions resumed after a handoff. */
export function taskBoardText(tasks: ThreadTask[], names: Record<string, string>, editor = false): string {
  const edit = editor ? `\n${EDIT}` : '';
  if (!tasks.length) return '[Ark] Current task board: no tasks. This replaces any earlier board.' + edit;
  const who = (id: string) => (id === 'user' ? 'the user' : id === 'ark' ? 'Ark' : names[id] ?? id);
  return '[Ark] Current task board (replaces earlier boards; the user and the thread\'s lead keep it; assignment does not change turn order):\n' + tasks.map((t) =>
    `- ${JSON.stringify(t.title)} | ${TASK_LABELS[t.status]} | ${t.agent ? `${names[t.agent] ?? t.agent} (@${t.agent})` : 'Unassigned'} | id ${shortId(t.id)}` +
    (t.note ? ` | note: ${JSON.stringify(t.note)}` : '') +
    (t.doneAt ? ` | done ${new Date(t.doneAt).toISOString()}` : t.startedAt ? ` | started ${new Date(t.startedAt).toISOString()}` : '') +
    (t.by ? ` | last change by ${who(t.by)}` : ''),
  ).join('\n') + edit;
}
