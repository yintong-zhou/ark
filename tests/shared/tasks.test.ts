import { expect, test } from 'vitest';
import { applyBoard, boardOps, canEditBoard, stamp, syncPhaseCards, taskBoardText, taskInput, taskTiming } from '../../src/shared/tasks';
import { threadProgress } from '../../src/shared/progress';
import type { BuildPhase, Thread, ThreadTask } from '../../src/shared/thread';

test('task input trims the title and copies only known fields', () => {
  expect(taskInput({ title: '  Fix layout  ', status: 'doing', agent: 'developer', note: ' half done ', extra: 'ignored' }))
    .toEqual({ title: 'Fix layout', status: 'doing', agent: 'developer', note: 'half done' });
  expect(taskInput({ title: 'Unassigned', status: 'blocked', note: '  ' })).toEqual({ title: 'Unassigned', status: 'blocked' });
});

test.each([
  null, [], 'task', {},
  { title: ' ', status: 'todo' },
  { title: 'x'.repeat(201), status: 'todo' },
  { title: 'a\0b', status: 'todo' },
  { title: 'x', status: 'unknown' },
  { title: 'x', status: 'todo', agent: null },
  { title: 'x', status: 'todo', agent: '../developer' },
  { title: 'x', status: 'todo', note: 'n'.repeat(301) },
  { title: 'x', status: 'todo', note: 5 },
])('rejects invalid task payload %j', (value) => expect(() => taskInput(value)).toThrow());

test('agent board includes status, assignment, short id, note and times, quotes titles and handles an empty board', () => {
  expect(taskBoardText([], {})).toContain('no tasks');
  expect(taskBoardText([], {})).not.toContain('"board"');
  const text = taskBoardText([
    { id: 'abcdef0123456789', title: 'Fix\nlayout', status: 'doing', agent: 'developer', note: 'wip', startedAt: 0, by: 'user' },
    { id: 'b', title: 'Check', status: 'done' },
  ], { developer: 'Developer' });
  expect(text).toContain('"Fix\\nlayout" | In progress | Developer (@developer) | id abcdef01');
  expect(text).toContain('note: "wip"');
  expect(text).toContain('last change by the user');
  expect(text).toContain('"Check" | Done | Unassigned');
});

test('only an editor is told how to edit the board', () => {
  expect(taskBoardText([], {}, true)).toContain('{"board":[');
  expect(taskBoardText([{ id: 'abcdef01', title: 'x', status: 'todo' }], {}, true)).toContain('never delete');
  expect(taskBoardText([{ id: 'abcdef01', title: 'x', status: 'todo' }], {})).not.toContain('{"board":[');
});

test('the Head of Staff and the planner edit the board once the team exists', () => {
  const t = { phase: 'planning', roles: { planner: 'pm', builders: ['dev'] } } as Pick<Thread, 'phase' | 'roles'>;
  expect(canEditBoard(t, 'head-of-staff')).toBe(true);
  expect(canEditBoard(t, 'pm')).toBe(true);
  expect(canEditBoard(t, 'dev')).toBe(false);
  expect(canEditBoard({ ...t, phase: 'team' }, 'head-of-staff')).toBe(false);
});

test('board edits parse to add and set, and refuse anything else', () => {
  expect(boardOps([{ add: ' Write copy ', status: 'doing', agent: 'writer', note: 'now' }, { set: 'abcd1234', status: 'done' }]))
    .toEqual([{ add: 'Write copy', status: 'doing', agent: 'writer', note: 'now' }, { set: 'abcd1234', status: 'done' }]);
  for (const bad of [[], 'x', Array.from({ length: 21 }, () => ({ add: 'x' })), [{ remove: 'abcd1234' }], [{ add: 'x', set: 'abcd1234' }], [{ set: 'ab' }], [{ add: 'x', status: 'later' }], [{ add: 'x', agent: '../x' }], [null]]) {
    expect(() => boardOps(bad)).toThrow();
  }
});

test('stamping keeps the first start, sets the finish and clears it on reopening', () => {
  const todo = stamp(undefined, { title: 'a', status: 'todo' }, 'id', 'user', 10);
  expect(todo).toEqual({ id: 'id', title: 'a', status: 'todo', by: 'user', createdAt: 10 });
  const doing = stamp(todo, { title: 'a', status: 'doing' }, 'id', 'pm', 20);
  expect(doing).toMatchObject({ createdAt: 10, startedAt: 20, by: 'pm' });
  const done = stamp(doing, { title: 'a', status: 'done' }, 'id', 'pm', 90);
  expect(done).toMatchObject({ startedAt: 20, doneAt: 90 });
  expect(stamp(done, { title: 'b', status: 'done' }, 'id', 'user', 99).doneAt).toBe(90);
  const reopened = stamp(done, { title: 'a', status: 'doing' }, 'id', 'user', 100);
  expect(reopened.startedAt).toBe(20);
  expect(reopened).not.toHaveProperty('doneAt');
});

test('applying edits moves cards, assigns only team members, and reports what it refused', () => {
  let n = 0;
  const o = { by: 'pm', now: 1000, newId: () => `new${++n}-0000`, canAssign: (a: string) => a === 'dev' };
  const board: ThreadTask[] = [{ id: 'abcd1234-aaaa', title: 'Build', status: 'todo' }, { id: 'abcd9999-bbbb', title: 'Twin', status: 'todo' }];
  const r = applyBoard(board, [
    { set: 'abcd1234', status: 'doing', note: 'started', agent: 'dev' },
    { add: 'Ship', agent: 'dev' },
    { add: 'Stranger', agent: 'outsider' },
    { set: 'abcd', status: 'done' },
    { set: 'zzzz', status: 'done' },
  ], o);
  expect(r.tasks.map((t) => [t.title, t.status, t.agent, t.note])).toEqual([['Build', 'doing', 'dev', 'started'], ['Twin', 'todo', undefined, undefined], ['Ship', 'todo', 'dev', undefined]]);
  expect(r.tasks[0]).toMatchObject({ startedAt: 1000, by: 'pm' });
  expect(r.applied).toEqual(['moved "Build" to In progress', 'added "Ship" (To do)']);
  expect(r.problems).toEqual(['Stranger: outsider is not on this team', 'abcd: ambiguous card id', 'zzzz: unknown card id']);
  expect(applyBoard(r.tasks, [{ set: 'abcd1234', note: '' }], o).tasks[0]).not.toHaveProperty('note');
  expect(applyBoard(Array.from({ length: 100 }, (_, i) => ({ id: `${i}`, title: 'x', status: 'todo' as const })), [{ add: 'one more' }], o).problems[0]).toContain('full');
});

test('timing says how long a card has run or took', () => {
  const t = (o: Partial<ThreadTask>): ThreadTask => ({ id: 'a', title: 'x', status: 'doing', ...o });
  expect(taskTiming(t({}), 5)).toBeUndefined();
  expect(taskTiming(t({ startedAt: 0 }), 90 * 60_000)).toBe('In progress for 1h 30m');
  expect(taskTiming(t({ status: 'blocked', startedAt: 0 }), 5 * 60_000)).toBe('Started 5 min ago');
  expect(taskTiming(t({ status: 'done', startedAt: 0, doneAt: 20_000 }), 1e9)).toBe('Done in under 1 min');
});

const phase = (step: BuildPhase['step']): BuildPhase => ({ title: 'p', text: '', step, rounds: 0, notes: 0, open: 0 });
const thread = (o: Partial<Thread>) => ({ phase: 'planning', team: [], ...o }) as Thread;

test('progress counts build phases while building, else board cards, else nothing', () => {
  const build = { worktree: 'w', branch: 'b', plan: 'p', current: 1, phases: [phase('done'), phase('develop'), phase('develop'), phase('develop')] };
  expect(threadProgress(thread({ phase: 'build', build }))).toEqual({ done: 1, total: 4, pct: 38, label: '1 of 4 phases built' });
  const tasks: ThreadTask[] = [{ id: 'a', title: 'a', status: 'done' }, { id: 'b', title: 'b', status: 'doing' }, { id: 'c', title: 'c', status: 'blocked' }, { id: 'd', title: 'd', status: 'todo' }];
  expect(threadProgress(thread({ tasks }))).toMatchObject({ done: 1, total: 4, pct: 38 });
  expect(threadProgress(thread({ phase: 'build', build, tasks }))?.label).toContain('phases');
  expect(threadProgress(thread({ phase: 'done', build }))).toMatchObject({ pct: 100 });
  expect(threadProgress(thread({}))).toBeUndefined();
});

test('phase cards follow the build: adopted by title, moved by step, left alone when nothing changed', () => {
  const phase = (title: string, step: BuildPhase['step'], extra: Partial<BuildPhase> = {}): BuildPhase => ({ title, text: '', step, rounds: 0, notes: 0, open: 0, builder: 'dev', ...extra });
  let n = 0;
  const o = { now: 5, newId: () => `new-${++n}` };
  const own: ThreadTask = { id: 'mine', title: 'phase 1: picker', status: 'todo', note: 'from the head', by: 'head' };
  const build = { worktree: 'w', branch: 'b', plan: 'p', current: 0, phases: [phase('Picker', 'review'), phase('Docs', 'develop')] };
  const first = syncPhaseCards([own], build, o);
  expect(first).toMatchObject([
    { id: 'mine', title: 'phase 1: picker', status: 'doing', note: 'In code review', agent: 'dev', phase: '1:0', by: 'ark', startedAt: 5 },
    { id: 'new-1', title: 'Phase 2: Docs', status: 'todo', phase: '1:1' },
  ]);
  expect(syncPhaseCards(first, build, { ...o, now: 9 })).toBe(first); // idempotent
  const later = syncPhaseCards(first, { ...build, current: 1, phases: [phase('Picker', 'done'), phase('Docs', 'blocked')] }, { ...o, now: 9 });
  expect(later.map((t) => [t.status, t.note])).toEqual([['done', 'Built'], ['blocked', 'Blocked: waiting for your reply']]);
  expect(stamp(later[0], { title: 'renamed', status: 'done' }, 'mine', 'user', 10).phase).toBe('1:0'); // a user edit keeps the link
  expect(syncPhaseCards([], { ...build, phases: [phase('x'.repeat(300), 'develop')] }, o)[0].title).toHaveLength(200);
});

test('execution evidence controls progress and automatic phase cards', () => {
  const execution = {
    version: 1, requestSeq: 1, alignedSeq: 1, outcome: 'partial', denied: [], delegations: [], attempts: [], budget: { limit: 20, used: 20, spentUsd: 0 },
    requirements: [
      { id: 'a', title: 'A', phase: 1, priority: 1, dependsOn: [], expected: 'proof', proof: 'check', status: 'verified' },
      { id: 'b', title: 'B', phase: 1, priority: 1, dependsOn: [], expected: 'proof', proof: 'manual', status: 'blocked' },
    ],
  } as NonNullable<Thread['build']>['execution'];
  const build = { worktree: 'w', branch: 'b', plan: 'p', current: 0, phases: [phase('done')], execution };
  expect(threadProgress(thread({ phase: 'done', build }))).toMatchObject({ done: 1, total: 2, pct: 50 });
  expect(syncPhaseCards([], build, { now: 1, newId: () => 'new' })[0]).toMatchObject({ status: 'blocked', note: 'Partial: 1/2 requirements verified' });
  const empty = { ...build, execution: { ...execution!, requirements: [] } };
  expect(threadProgress(thread({ phase: 'build', build: empty }))).toMatchObject({ done: 1, total: 1, pct: 100 });
  const tasks: ThreadTask[] = [{ id: 'task', title: 'Follow up', status: 'todo' }];
  expect(threadProgress(thread({ phase: 'planning', build, tasks }))).toMatchObject({ done: 0, total: 1, pct: 0, label: '0 of 1 tasks done' });
  const cancelled = { ...empty, execution: { ...empty.execution, outcome: 'cancelled' as const } };
  expect(syncPhaseCards([], cancelled, { now: 1, newId: () => 'new' })[0]).toMatchObject({ status: 'blocked', note: 'Cancelled' });
});
