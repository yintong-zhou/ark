import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { AgentDef } from '@shared/agent-file';
import { MANAGER, type Thread, type ThreadMessage } from '@shared/thread';
import { LimitError } from '@shared/limit';
import { HEAD } from '../../src/main/services/head-of-staff';
import type { ImageInput } from '@shared/attachments';
import type { ChatEvent, TokenCount, TurnResult, UsageWindow } from '@shared/types';
import { SEED_AGENTS } from '../fixtures/catalog-agents';
import { IT_SERVICES_AGENTS } from '../../src/main/services/it-services';
import { Conductor } from '../../src/main/services/threads/conductor';
import { ThreadStore } from '../../src/main/services/threads/store';
import { NOTES } from '../../src/main/services/threads/protocol';
import { branchName, type CheckResult, type Install } from '../../src/main/services/threads/workspace';

type Reply = string | Error | { text: string; tokens: TokenCount; contextWindow: number; contextUsed?: number };

/** A fake AgentRunner: replies come from a per-agent queue; a turn with nothing queued stays pending. */
function fakeRunner() {
  let n = 0;
  const agentOf = new Map<string, string>();
  const queues = new Map<string, Reply[]>();
  const pending = new Map<string, { resolve: (r: TurnResult) => void; reject: (e: Error) => void }>();
  const deliver = (agent: string) => {
    const q = queues.get(agent) ?? [];
    for (const [chatId, p] of pending) {
      if (agentOf.get(chatId) !== agent || !q.length) continue;
      const x = q.shift()!;
      pending.delete(chatId);
      if (x instanceof Error) p.reject(x);
      else if (typeof x === 'string') p.resolve({ text: x, model: 'haiku', tokens: { input: 10, cached: 0, output: 5 }, contextWindow: 1000 });
      else p.resolve({ model: 'haiku', ...x });
    }
  };
  const listeners = new Set<(chatId: string, e: ChatEvent) => void>();
  const r = {
    skillWarnings: [] as string[],
    started: [] as AgentDef[],
    starts: [] as { id: string; dir: string; permissions: string }[],
    codes: [] as { id: string; mode?: string; projectCode?: boolean }[], // what each start was told about project code
    answers: [] as [string, string, boolean][],
    turns: [] as { agent: string; chatId: string; text: string; images?: ImageInput[] }[],
    stopped: [] as string[],
    gate: undefined as Promise<void> | undefined, // when set, startAgent waits for it
    reports: { engine: 'claude' as 'claude' | 'codex', rerouted: false }, // what startAgent says about the engine
    choices: [] as unknown[], // the engine, model and effort each start was given after a usage limit
    startAgent: async (agent: AgentDef, dir: string, permissions?: string, mode?: string, _engine?: string, projectCode?: boolean, choice?: unknown) => {
      r.started.push(agent);
      r.choices.push(choice);
      r.codes.push({ id: agent.id, mode, projectCode });
      r.starts.push({ id: agent.id, dir, permissions: permissions ?? 'read-only' });
      await r.gate;
      const chatId = `c${++n}`;
      agentOf.set(chatId, agent.id);
      return { chatId, engine: r.reports.engine, model: 'haiku', skillWarnings: r.skillWarnings, ...(r.reports.rerouted ? { rerouted: true as const } : {}) };
    },
    turn: (chatId: string, text: string, _timeout?: number, _message?: string, images?: ImageInput[]) =>
      new Promise<TurnResult>((resolve, reject) => {
        const agent = agentOf.get(chatId)!;
        r.turns.push({ agent, chatId, text, images });
        pending.set(chatId, { resolve, reject });
        deliver(agent);
      }),
    compacts: [] as string[],
    compactError: undefined as Error | undefined,
    compact: async (chatId: string) => {
      r.compacts.push(chatId);
      if (r.compactError) throw r.compactError;
    },
    stop: (chatId: string) => {
      r.stopped.push(chatId);
      pending.get(chatId)?.reject(new Error('stopped'));
      pending.delete(chatId);
    },
    answer: (chatId: string, id: string, allow: boolean) => void r.answers.push([chatId, id, allow]),
    onEvent: (cb: (chatId: string, e: ChatEvent) => void) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    emit: (chatId: string, e: ChatEvent) => listeners.forEach((cb) => cb(chatId, e)),
    reply: (agent: string, ...replies: Reply[]) => {
      queues.set(agent, [...(queues.get(agent) ?? []), ...replies]);
      deliver(agent);
    },
  };
  return r;
}

/** A fake Workspace: records every call; runChecks returns the queued results, or all passing. */
function fakeWorkspace() {
  let n = 0;
  const w = {
    calls: [] as unknown[][],
    headResult: 'abcdef0123456789' as string | undefined,
    currentBranch: undefined as string | null | undefined,
    createdBranch: '' as string,
    checks: [] as string[],
    results: [] as CheckResult[][],
    diffText: 'diff --git a/x b/x',
    commitError: undefined as Error | undefined, // thrown once by the next commitAll
    head: async (dir: string) => (w.calls.push(['head', dir]), w.headResult),
    notRoots: [] as string[], // folders inside a repository that are not its top folder
    isRepoRoot: async (dir: string) => !w.notRoots.includes(dir),
    addWorktree: async (repo: string, path: string, branch: string) => { mkdirSync(path, { recursive: true }); w.createdBranch = branch; w.calls.push(['addWorktree', repo, path, branch]); },
    branch: async (dir: string) => { w.calls.push(['branch', dir]); return w.currentBranch === undefined ? w.createdBranch : w.currentBranch ?? undefined; },
    commitAll: async (dir: string, message: string) => {
      w.calls.push(['commitAll', dir, message]);
      const e = w.commitError;
      w.commitError = undefined;
      if (e) throw e;
      return `${++n}`.padStart(12, 's');
    },
    commitPlan: async (dir: string, file: string, message: string) => {
      w.calls.push(['commitPlan', dir, file, message]); w.calls.push(['commitAll', dir, message]);
      const e = w.commitError; w.commitError = undefined; if (e) throw e;
      return `${++n}`.padStart(12, 's');
    },
    diff: async (dir: string, base: string) => (w.calls.push(['diff', dir, base]), w.diffText),
    changesResult: [] as string[],
    changes: async (dir: string) => (w.calls.push(['changes', dir]), w.changesResult),
    log: async () => '',
    projectChecks: () => w.checks,
    // As the real one types them: a root script is `npm run <s>`, and test is also `npm test`.
    checkCommands: () => w.checks.flatMap((s) => (/^\w+$/.test(s) ? [`npm run ${s}`, ...(s === 'test' ? ['npm test'] : [])] : [s])),
    installsResult: [] as Install[],
    installs: () => w.installsResult,
    ignoresModules: true,
    ignored: async (dir: string, path: string) => (w.calls.push(['ignored', dir, path]), w.ignoresModules),
    // 'abort': resolves only 50 ms after its signal aborts; 'never': never resolves.
    hold: undefined as 'abort' | 'never' | undefined,
    signal: undefined as AbortSignal | undefined,
    runChecks: async (dir: string, scripts: string[], _timeoutMs?: number, signal?: AbortSignal) => {
      w.calls.push(['runChecks', dir, scripts]);
      w.signal = signal;
      const r = w.results.shift() ?? scripts.map((script) => ({ script, ok: true, tail: '' }));
      if (w.hold === 'never') await new Promise(() => {});
      if (w.hold === 'abort') await new Promise((done) => signal!.addEventListener('abort', () => setTimeout(done, 50)));
      return r;
    },
  };
  return w;
}

let agents: AgentDef[];
const catalog = { get: (id: string) => agents.find((a) => a.id === id), list: () => ({ agents, invalid: [] }) };
const ark = (o: object, text = 'ok') => `${text}\n\n\`\`\`ark\n${JSON.stringify(o)}\n\`\`\``;
const TEAM = ark({ team: [{ agent: 'planner', reason: 'plans' }, { agent: 'seo', reason: 'ranks' }], leftOut: 'no marketing' });
const tick = () => new Promise((r) => setTimeout(r, 0));

let root: string;
let store: ThreadStore;
let runner: ReturnType<typeof fakeRunner>;
let ws: ReturnType<typeof fakeWorkspace>;
let worktrees: string;
let c: Conductor;
let windows: () => { fiveHour?: UsageWindow } | undefined;
let contextMode: 'handoff' | 'compact';
let projectId: string;
beforeEach(() => {
  agents = [...SEED_AGENTS];
  root = mkdtempSync(join(tmpdir(), 'ark-conductor-'));
  mkdirSync(join(root, 'app'));
  store = new ThreadStore(join(root, 'data'));
  projectId = store.addProject(join(root, 'app')).id;
  runner = fakeRunner();
  ws = fakeWorkspace();
  worktrees = join(root, 'wt');
  windows = () => undefined;
  contextMode = 'handoff';
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => windows(), contextMode: () => contextMode });
});
afterEach(() => {
  c.stopAll();
  rmSync(root, { recursive: true, force: true });
});

/** Resolves once no thread is running (its loop has settled). */
async function idle() {
  for (let i = 0; i < 200; i++) {
    await tick();
    if (store.threads().every((t) => t.status !== 'running')) return;
  }
  throw new Error('a loop is still running');
}
/** Resolves once `n` turns have been sent to the runner. */
async function turns(n: number) {
  for (let i = 0; i < 200 && runner.turns.length < n; i++) await tick();
  expect(runner.turns).toHaveLength(n);
}
const thread = (id: string) => store.get(id) as Thread;
const last = (id: string) => store.messages(id).at(-1) as ThreadMessage;
// Existing workflow tests explicitly exercise manual sessions.
const create = (projectId: string, text: string, files: import('@shared/attachments').Upload[] = []) => c.create(projectId, text, files, 'ask');

test('activity: a speaking agent starts as thinking and follows engine events without duplicate pushes', async () => {
  const updates: unknown[][] = [];
  const unsubscribe = c.onActivity((id, a) => updates.push([id, a]));
  const t = create(projectId, 'Test');
  await turns(1);
  const initial = c.activity(t.id)!;
  expect(initial).toEqual({ agent: MANAGER, action: 'thinking', since: expect.any(Number) });
  runner.emit(runner.turns[0].chatId, { type: 'activity', action: 'editing' });
  runner.emit(runner.turns[0].chatId, { type: 'activity', action: 'editing' });
  const edited = { agent: MANAGER, action: 'editing', since: initial.since };
  expect(c.activity(t.id)).toEqual(edited);
  expect(Object.keys(c.activity(t.id)!)).toEqual(['agent', 'action', 'since']);
  expect(updates.filter(([, a]) => (a as { action?: string } | undefined)?.action === 'editing')).toEqual([[t.id, edited]]);
  unsubscribe();
});

test('activity: a second turn of the same agent starts again as thinking with a new start time', async () => {
  const t = create(projectId, 'Test');
  await turns(1);
  const first = c.activity(t.id)!;
  runner.emit(runner.turns[0].chatId, { type: 'activity', action: 'editing' });
  await new Promise((r) => setTimeout(r, 5));
  // a team with an unknown agent: the Head of Staff is asked again, so it speaks twice in a row
  runner.reply(MANAGER, ark({ team: [{ agent: 'ghost', reason: 'boo' }], leftOut: '' }));
  await turns(2);
  expect(runner.turns[1].agent).toBe(MANAGER);
  const second = c.activity(t.id)!;
  expect(second.action).toBe('thinking');
  expect(second.since).toBeGreaterThan(first.since);
});

test.each(['reply', 'pause', 'error'] as const)('activity: cleared after %s', async (outcome) => {
  const updates: unknown[][] = [];
  c.onActivity((id, a) => updates.push([id, a]));
  const t = create(projectId, 'Test');
  await turns(1);
  expect(c.activity(t.id)).toBeDefined();
  if (outcome === 'pause') await c.pause(t.id);
  else {
    runner.reply(MANAGER, outcome === 'error' ? new Error('failed') : TEAM);
    await idle();
  }
  expect(c.activity(t.id)).toBeUndefined();
  expect(updates).toContainEqual([t.id, undefined]);
});

test('activity: ignores other and removed chats and drops the removed thread', async () => {
  const t = await planning();
  await turns(2);
  runner.reply(MANAGER, ark({ next: 'planner' }));
  await turns(3);
  const initial = c.activity(t.id);
  const updates: unknown[][] = [];
  c.onActivity((id, a) => updates.push([id, a]));
  runner.emit(runner.turns[0].chatId, { type: 'activity', action: 'running' });
  runner.emit('unknown', { type: 'activity', action: 'running' });
  expect(c.activity(t.id)).toEqual(initial);
  expect(updates).toEqual([]);
  await c.pause(t.id);
  await c.remove(t.id, async (path) => rmSync(path, { recursive: true }));
  updates.length = 0;
  runner.emit(runner.turns[2].chatId, { type: 'activity', action: 'editing' });
  expect(c.activity(t.id)).toBeUndefined();
  expect(updates).toEqual([]);
});

/** A thread past the team phase: PM proposed planner + seo, the user approved. */
async function planning(first = 'Build a landing page') {
  runner.reply(MANAGER, TEAM);
  const t = create(projectId, first);
  await idle();
  c.approveTeam(t.id, ['planner', 'seo']);
  return t;
}

test('create runs the manager with the catalog and waits on its team card', async () => {
  runner.reply(MANAGER, TEAM);
  const t = create(projectId, 'Build a landing page\nwith a form');
  expect(t.title).toBe('Build a landing page');
  await idle();
  expect(runner.turns[0].text).toContain('[User] Build a landing page');
  expect(runner.turns[0].text).toContain('Catalog:');
  expect(runner.started[0].prompt).toContain('# Working in an Ark thread');
  expect(thread(t.id).status).toBe('waiting');
  const m = last(t.id);
  expect(m.kind === 'agent' && m.control?.kind).toBe('team');
});

test('with no agents a thread does not start and no engine is called', () => {
  const none = { get: () => undefined, list: () => ({ agents: [], invalid: [] }) };
  const empty = new Conductor({ store, catalog: none, head: () => HEAD, runner, workspace: ws, worktrees, windows: () => undefined });
  expect(() => empty.create(projectId, 'x')).toThrow('No agents yet. Create an agent or add a ready team in Agents.');
  expect(store.threads()).toEqual([]);
  expect(runner.started).toEqual([]);
});

test('the Head of Staff runs from its built-in profile and is not offered to itself', async () => {
  runner.reply(MANAGER, TEAM);
  create(projectId, 'Build a landing page');
  await idle();
  expect(runner.started[0]).toMatchObject({ id: MANAGER, name: 'Head of Staff' });
  expect(runner.started[0].prompt).toContain('You are the Head of Staff of this thread');
  expect(runner.turns[0].text).not.toContain('- head-of-staff:');
});


test('deleting a thread protects running turns and worktrees and stops idle sessions', async () => {
  const t = create(projectId, 'Test');
  await turns(1);
  const trash = async (path: string) => rmSync(path, { recursive: true });
  await expect(c.remove(t.id, trash)).rejects.toThrow('Pause the thread');
  await c.pause(t.id);
  const paused = thread(t.id);
  store.save({ ...paused, build: { worktree: 'wt', branch: 'b', plan: '', phases: [], current: 0 } });
  await expect(c.remove(t.id, trash)).rejects.toThrow('Remove the thread worktree');
  store.save(paused);
  await c.remove(t.id, trash);
  expect(store.get(t.id)).toBeUndefined();
});

test('removing a project pauses running threads and keeps them for reimport', async () => {
  const t = create(projectId, 'Test');
  await turns(1);
  const dir = store.projects()[0].dir;
  await c.removeProject(projectId);
  expect(store.projects()).toEqual([]);
  expect(thread(t.id).status).toBe('idle');
  expect(runner.stopped).toContain(runner.turns[0].chatId);
  expect(store.addProject(dir).id).toBe(projectId);
  expect(store.get(t.id)).toBeDefined();
});

test('IT Services team participates in planning, username mentions and assigned tasks', async () => {
  const ids = IT_SERVICES_AGENTS.map((a) => a.id);
  runner.reply(MANAGER, ark({ team: ids.map((agent) => ({ agent, reason: 'Relevant specialist' })) }));
  const t = create(projectId, 'Plan an IT service');
  await idle();
  expect(runner.turns[0].text).toContain('frontend_dev: Gon - Frontend dev');
  c.approveTeam(t.id, ids);
  runner.reply(MANAGER, ark({ next: 'dev_manager' }), ark({ ask: 'Continue?' }));
  runner.reply('dev_manager', 'Objective: implement the approved service. Owner: @frontend_dev.');
  await idle();
  c.saveTask(t.id, null, { title: 'Plan the interface', status: 'todo', agent: 'frontend_dev' });
  c.send(t.id, '@frontend_dev which API contract is needed?');
  runner.reply('frontend_dev', ark({ ask: 'Which API is approved?' }));
  await idle();
  expect(thread(t.id)).toMatchObject({ phase: 'planning', status: 'waiting', waitingOn: 'frontend_dev' });
  expect(thread(t.id).team).toEqual([MANAGER, ...ids]);
  expect(runner.turns.at(-1)).toMatchObject({ agent: 'frontend_dev', text: expect.stringContaining('Plan the interface') });
  expect(runner.started.at(-1)?.prompt).toContain('Your username is @frontend_dev');
  expect(runner.starts.filter((s) => ids.includes(s.id)).every((s) => s.permissions === 'read-only')).toBe(true);
  expect(ws.calls).toEqual([]); // advisory roles never create a worktree or start a build
});

test('approve then planning: manager gives the floor, member replies, floor returns to manager', async () => {
  const t = await planning();
  runner.reply(MANAGER, ark({ next: 'planner' }), ark({ ask: 'Which colour?' }));
  runner.reply('planner', 'I suggest three sections.');
  await idle();
  expect(runner.turns.map((x) => x.agent)).toEqual([MANAGER, MANAGER, 'planner', MANAGER]);
  expect(store.messages(t.id).some((m) => m.kind === 'note' && m.text === 'Team approved: Head of Staff, Planner, SEO.')).toBe(true);
  expect(thread(t.id)).toMatchObject({ status: 'waiting', waitingOn: MANAGER, phase: 'planning' });
  expect(thread(t.id).speaking).toBeUndefined();
});

test("the member's second turn only gets what it has not seen", async () => {
  await planning('Build a landing page');
  runner.reply(MANAGER, ark({ next: 'planner' }), ark({ next: 'planner' }), ark({ ask: 'Ok?' }));
  runner.reply('planner', 'first answer', 'second answer');
  await idle();
  const planner = runner.turns.filter((x) => x.agent === 'planner');
  expect(planner).toHaveLength(2);
  expect(planner[0].text).toContain('[User] Build a landing page');
  expect(planner[0].text).toContain('[Ark] Team: head-of-staff (Head of Staff)');
  expect(planner[1].text).not.toContain('[User] Build a landing page');
  expect(planner[1].text).not.toContain('Team:');
  expect(planner[1].text).not.toContain('first answer');
  expect(planner[1].chatId).toBe(planner[0].chatId);
});

test('plan reply writes plan.md and waits; startDeveloper moves to build', async () => {
  const t = await planning();
  await expect(c.startDeveloper(t.id)).rejects.toThrow('The developer can start only once the plan is ready');
  runner.reply(MANAGER, ark({ next: 'planner' }));
  runner.reply('planner', ark({ plan: true }, '# Plan\n## Phase 1: Setup'));
  await idle();
  expect(thread(t.id).status).toBe('waiting');
  expect(thread(t.id).waitingOn).toBeUndefined();
  const plan = join(root, 'data', 'threads', t.id, 'plan.md');
  expect(existsSync(plan) && readFileSync(plan, 'utf8')).toBe('# Plan\n## Phase 1: Setup');
  store.save({ ...thread(t.id), team: [...thread(t.id).team, 'developer', 'code-reviewer', 'security-reviewer'], roles: { builders: ['developer'], codeReview: 'code-reviewer', securityReview: 'security-reviewer' } });
  await c.startDeveloper(t.id);
  expect(thread(t.id).phase).toBe('build');
});

test('user message during a turn routes the next speaker', async () => {
  const t = await planning();
  await turns(2); // PM's planning turn is pending
  c.send(t.id, '@seo what about keywords?');
  runner.reply(MANAGER, ark({ next: 'planner' }));
  runner.reply('seo', ark({ ask: 'Which market?' }));
  await idle();
  expect(runner.turns.map((x) => x.agent)).toEqual([MANAGER, MANAGER, 'seo']);
  expect(thread(t.id)).toMatchObject({ status: 'waiting', waitingOn: 'seo' });
});

test('a user message during a turn that ends in an ask still routes the next speaker', async () => {
  const t = await planning();
  await turns(2);
  c.send(t.id, '@seo what about keywords?');
  runner.reply(MANAGER, ark({ ask: 'Which colour?' }));
  runner.reply('seo', 'Use these keywords.', ark({ ask: 'Ok?' }));
  runner.reply(MANAGER, ark({ ask: 'Done?' }));
  await idle();
  expect(runner.turns.map((x) => x.agent).slice(0, 3)).toEqual([MANAGER, MANAGER, 'seo']);
});

test('pause stops the turn and the loop', async () => {
  const t = await planning();
  await turns(2);
  const before = store.messages(t.id).length;
  await c.pause(t.id);
  expect(thread(t.id)).toMatchObject({ status: 'idle' });
  expect(thread(t.id).speaking).toBeUndefined();
  expect(runner.stopped).toEqual([runner.turns[1].chatId]);
  runner.reply(MANAGER, ark({ next: 'planner' }));
  for (let i = 0; i < 10; i++) await tick();
  expect(store.messages(t.id)).toHaveLength(before);
  expect(runner.turns).toHaveLength(2);
  expect(thread(t.id).status).toBe('idle');
});

const tierOf = (i: number) => runner.started[i].tier;

test('a hard turn runs in a fresh session one tier up, then the member goes back to its own', async () => {
  const t = await planning();
  runner.reply(MANAGER, ark({ next: 'planner' }), ark({ next: 'planner', level: 'heavy' }), ark({ next: 'planner' }), ark({ ask: 'Done?' }));
  runner.reply('planner', 'one', 'two', 'three');
  await idle();
  const planners = runner.started.map((a, i) => [a.id, i] as const).filter(([id]) => id === 'planner').map(([, i]) => i);
  expect(planners.map(tierOf)).toEqual(['standard', 'heavy', 'standard']);
  const chats = runner.turns.filter((x) => x.agent === 'planner').map((x) => x.chatId);
  expect(runner.stopped).toEqual(expect.arrayContaining([chats[0], chats[1]]));
  expect(thread(t.id).status).toBe('waiting');
});

test('a paused hard turn leaves no bumped session behind', async () => {
  const t = await planning();
  runner.reply(MANAGER, ark({ next: 'planner', level: 'heavy' }));
  await until(() => runner.turns.some((x) => x.agent === 'planner')); // the hard turn is pending
  await c.pause(t.id);
  runner.reply('planner', 'back');
  runner.reply(MANAGER, ark({ ask: 'Done?' }));
  c.send(t.id, '@planner hello');
  await idle();
  expect(runner.started.filter((a) => a.id === 'planner').map((a) => a.tier)).toEqual(['heavy', 'standard']);
});

test('a usage limit shows the limit card with resume notes; continuing restarts the agent on the picked model', async () => {
  const t = await planning('Build a landing page');
  runner.reply(MANAGER, ark({ next: 'planner' }));
  runner.reply('planner', new LimitError("You've hit your limit", 'claude', { usedPct: 100, resetsAt: 1793900000, minutes: 300 }));
  await idle();
  const card = last(t.id);
  expect(card).toMatchObject({ kind: 'limit', agent: 'planner', engine: 'claude', window: '5-hour', resetsAt: 1793900000, engines: ['claude', 'codex'], suggestion: { engine: 'codex' } });
  expect(thread(t.id)).toMatchObject({ status: 'waiting', waitingOn: 'planner', limitCard: card.seq });
  const file = (card as Extract<ThreadMessage, { kind: 'limit' }>).file;
  expect(readFileSync(file, 'utf8')).toContain('# Resume notes: Planner');
  expect(runner.stopped).toContain(runner.turns.at(-1)!.chatId);

  expect(() => c.continueAfterLimit(t.id, card.seq, { engine: 'codex', model: 'gpt-5.5', effort: 'max' }, 'go')).toThrow('Pick an engine');
  runner.reply('planner', ark({ ask: 'Better?' }));
  c.continueAfterLimit(t.id, card.seq, { engine: 'codex', model: 'gpt-5.5', effort: 'high' }, '@planner continue');
  await idle();
  expect(runner.choices.at(-1)).toEqual({ engine: 'codex', model: 'gpt-5.5', effort: 'high' });
  expect(runner.turns.at(-1)).toMatchObject({ agent: 'planner', text: expect.stringContaining('@planner continue') });
  expect(runner.turns.at(-1)!.text).toContain('# Resume notes: Planner'); // the fresh session gets the notes inline
  expect(store.messages(t.id).some((m) => m.kind === 'note' && m.text === 'Planner continues on Codex (gpt-5.5, high effort).')).toBe(true);
  expect(thread(t.id).limitCard).toBeUndefined();
  expect(() => c.continueAfterLimit(t.id, card.seq, { engine: 'codex', model: 'gpt-5.5', effort: 'high' }, 'again')).toThrow('no longer pending');
});

test('waiting for the reset closes the limit card and keeps the agent on its engine', async () => {
  const t = await planning('Build a landing page');
  runner.reply(MANAGER, ark({ next: 'planner' }));
  runner.reply('planner', new LimitError('usage limit reached', 'codex'));
  await idle();
  const seq = thread(t.id).limitCard!;
  c.waitForLimit(t.id, seq);
  expect(thread(t.id).limitCard).toBeUndefined();
  expect(thread(t.id).choices).toBeUndefined();
  expect(last(t.id)).toMatchObject({ kind: 'note', text: 'Waiting for the limit to reset. Send a message to continue.' });
});

test('engine error then retry', async () => {
  const t = await planning('Build a landing page');
  runner.reply(MANAGER, ark({ next: 'planner' }));
  runner.reply('planner', new Error('exit code 1'));
  await idle();
  expect(last(t.id)).toMatchObject({ kind: 'note', text: 'Planner stopped: exit code 1' });
  expect(thread(t.id).status).toBe('error');
  const failed = runner.turns.at(-1)!.chatId;
  expect(runner.stopped).toContain(failed);
  runner.reply('planner', ark({ ask: 'Better?' }));
  c.send(t.id, '@planner try again');
  await idle();
  const retry = runner.turns.at(-1)!;
  expect(retry.agent).toBe('planner');
  expect(retry.chatId).not.toBe(failed);
  expect(retry.text).toContain('[User] Build a landing page');
  expect(retry.text).toContain('[User] @planner try again');
  expect(thread(t.id)).toMatchObject({ status: 'waiting', waitingOn: 'planner' });
});

test('fresh session replays from the handoff', async () => {
  runner.reply(MANAGER, { text: TEAM, tokens: { input: 600, cached: 0, output: 5 }, contextWindow: 1000 }, 'My handoff: team proposed.');
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(runner.turns[1]).toMatchObject({ agent: MANAGER, text: expect.stringContaining('[Ark] Your session is getting long.') });
  expect(runner.stopped).toEqual([runner.turns[0].chatId]);
  expect(thread(t.id).handoffs[MANAGER].seq).toBe(2); // includes the recorded engine assignment
  runner.reply(MANAGER, ark({ ask: 'Ready?' }));
  c.approveTeam(t.id, ['planner']);
  await idle();
  const fresh = runner.turns[2];
  expect(fresh.chatId).not.toBe(runner.turns[0].chatId);
  expect(fresh.text.startsWith('[Ark] You are continuing this thread in a fresh session.')).toBe(true);
  expect(fresh.text).toContain('My handoff: team proposed.');
  expect(fresh.text).toContain('[Ark] Team approved: Head of Staff, Planner.');
  expect(fresh.text).not.toContain('[User] Build a landing page');
});

test('a message sent during an agent turn reaches that agent next time', async () => {
  const t = await planning();
  await turns(2); // PM's planning turn is pending
  c.send(t.id, 'Use blue, please');
  runner.reply(MANAGER, ark({ ask: 'Which font?' }), ark({ ask: 'Anything else?' }));
  await idle();
  const pm = runner.turns.filter((x) => x.agent === MANAGER);
  expect(pm).toHaveLength(3);
  expect(pm[1].text).not.toContain('[User] Use blue, please');
  expect(pm[2].text).toContain('[User] Use blue, please');
  expect(pm[2].chatId).toBe(pm[1].chatId);
});

test('a failed handoff drops the session and keeps the reply step', async () => {
  runner.reply(MANAGER, { text: TEAM, tokens: { input: 600, cached: 0, output: 5 }, contextWindow: 1000 }, new Error('exit code 1'));
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(last(t.id)).toMatchObject({ kind: 'note', text: 'Head of Staff could not write a handoff: exit code 1' });
  expect(thread(t.id)).toMatchObject({ status: 'waiting', phase: 'team', handoffs: {} });
  expect(runner.stopped).toEqual([runner.turns[0].chatId]);
  runner.reply(MANAGER, ark({ ask: 'Ready?' }));
  c.approveTeam(t.id, ['planner']);
  await idle();
  expect(runner.turns[2].chatId).not.toBe(runner.turns[0].chatId);
  expect(runner.turns[2].text).toContain('[User] Build a landing page'); // no handoff: replays from the start
});

const FULL = { tokens: { input: 600, cached: 0, output: 5 }, contextWindow: 1000 };

test('auto compact keeps the same session and writes no handoff', async () => {
  contextMode = 'compact';
  runner.reply(MANAGER, { text: TEAM, ...FULL });
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(runner.compacts).toEqual([runner.turns[0].chatId]);
  expect(runner.stopped).toEqual([]);
  expect(thread(t.id)).toMatchObject({ status: 'waiting', phase: 'team', handoffs: {} });
  runner.reply(MANAGER, ark({ ask: 'Ready?' }));
  c.approveTeam(t.id, ['planner']);
  await idle();
  expect(runner.turns).toHaveLength(2);
  expect(runner.turns[1].chatId).toBe(runner.turns[0].chatId);
  expect(runner.turns[1].text).not.toContain('[User] Build a landing page'); // only what it has not seen
  expect(runner.turns[1].text).toContain('planner (Planner)'); // the summary may have lost the ids
  runner.reply(MANAGER, ark({ ask: 'Anything else?' }));
  c.send(t.id, 'Yes');
  await idle();
  expect(runner.turns[2].chatId).toBe(runner.turns[0].chatId);
  expect(runner.turns[2].text).not.toContain('planner (Planner)'); // once per compaction
});

test('a failed auto compact says why and hands off instead', async () => {
  contextMode = 'compact';
  runner.compactError = new Error('not supported');
  runner.reply(MANAGER, { text: TEAM, ...FULL }, 'My handoff.');
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(last(t.id)).toMatchObject({ kind: 'note', text: 'Head of Staff could not compact its session, so it hands off instead: not supported' });
  expect(thread(t.id).handoffs[MANAGER].text).toBe('My handoff.');
  expect(runner.stopped).toEqual([runner.turns[0].chatId]);
});

test('a session raised for one turn hands off even with auto compact', async () => {
  contextMode = 'compact';
  const t = await planning();
  runner.reply(MANAGER, ark({ next: 'planner', level: 'heavy' }), ark({ ask: 'Done?' }));
  runner.reply('planner', { text: 'one', ...FULL }, 'Planner handoff.');
  await idle();
  expect(runner.compacts).toEqual([]);
  expect(thread(t.id).handoffs.planner.text).toBe('Planner handoff.');
});

test('with auto compact, a lost session is replayed with the agent\'s own replies', async () => {
  contextMode = 'compact';
  runner.reply(MANAGER, { text: ark({ ask: 'Which colour?' }, 'I suggest blue.'), ...FULL });
  const t = create(projectId, 'Build a landing page');
  await idle();
  c.stopAll(); // Ark closes
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => windows(), contextMode: () => contextMode });
  runner.reply(MANAGER, ark({ ask: 'Anything else?' }));
  c.send(t.id, 'Green, please');
  await idle();
  const fresh = runner.turns.at(-1)!;
  expect(fresh.chatId).not.toBe(runner.turns[0].chatId);
  expect(fresh.text).toContain('[User] Build a landing page');
  expect(fresh.text).toContain('[Head of Staff] I suggest blue.');
});

test('stopAll stops a pending turn and saves the thread idle', async () => {
  const t = await planning();
  await turns(2);
  c.stopAll();
  expect(runner.stopped).toEqual(expect.arrayContaining(runner.started.map((_, i) => `c${i + 1}`)));
  expect(thread(t.id).status).toBe('idle');
  runner.reply(MANAGER, ark({ next: 'planner' }));
  for (let i = 0; i < 10; i++) await tick();
  expect(runner.turns).toHaveLength(2);
  expect(last(t.id).kind).toBe('note'); // "Team approved", nothing after it
});

test('pause during startAgent stops the session it started', async () => {
  let open!: () => void;
  runner.gate = new Promise((r) => (open = r));
  const t = create(projectId, 'Build a landing page');
  await c.pause(t.id);
  expect(thread(t.id).status).toBe('idle');
  open();
  for (let i = 0; i < 10; i++) await tick();
  expect(runner.stopped).toEqual(['c1']);
  expect(runner.turns).toHaveLength(0);
});

test('react records and does not start a turn', async () => {
  runner.reply(MANAGER, TEAM);
  const t = create(projectId, 'Build a landing page');
  await idle();
  const seen: ThreadMessage[] = [];
  c.onUpdate((u) => seen.push(...u.added));
  const target = last(t.id).seq;
  c.react(t.id, target, '👍');
  for (let i = 0; i < 5; i++) await tick();
  expect(last(t.id)).toMatchObject({ kind: 'reaction', target, emoji: '👍' });
  expect(seen).toEqual([last(t.id)]);
  expect(runner.turns).toHaveLength(1);
  expect(() => c.react(t.id, 1, '👍')).toThrow(); // seq 1 is the user's message
});

test('approveTeam outside the team phase throws', async () => {
  const t = await planning();
  await turns(2);
  expect(() => c.approveTeam(t.id, ['planner'])).toThrow();
  await c.pause(t.id);
  expect(() => c.approveTeam(t.id, ['planner'])).toThrow();
});

test('approveTeam rejects an unknown agent', async () => {
  runner.reply(MANAGER, TEAM);
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(() => c.approveTeam(t.id, ['planner', 'ghost'])).toThrow('Unknown agent: ghost');
  expect(thread(t.id).phase).toBe('team');
});

test('the manager gets the catalog on every team turn', async () => {
  const t = create(projectId, 'Build a landing page');
  await turns(1); // the manager's first turn is pending
  expect(runner.turns[0].text.split('Catalog:')).toHaveLength(2);
  await c.pause(t.id); // the session is gone
  runner.reply(MANAGER, TEAM);
  c.send(t.id, 'Keep it small');
  await idle();
  expect(runner.turns[1].chatId).not.toBe(runner.turns[0].chatId);
  expect(runner.turns[1].text).toContain('Propose the team');
  expect(runner.turns[1].text.split('Catalog:')).toHaveLength(2);
  expect(thread(t.id).status).toBe('waiting');
  // the session is live now: the next message does not repeat it
  runner.reply(MANAGER, TEAM);
  c.send(t.id, 'Add a tester');
  await idle();
  expect(runner.turns[2].chatId).toBe(runner.turns[1].chatId);
  expect(runner.turns[2].text).toContain('Catalog:');
});

test('a team pick outside the catalog gets one correction, and the good proposal waits as the card', async () => {
  const bad = ark({ team: [{ agent: 'planner', reason: 'plans' }, { agent: 'ghost', reason: 'boo' }], leftOut: '' });
  runner.reply(MANAGER, bad, TEAM);
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(runner.turns).toHaveLength(2);
  expect(runner.turns[1].text).toContain('unknown agent: ghost');
  expect(thread(t.id)).toMatchObject({ status: 'waiting', phase: 'team' });
  const m = last(t.id);
  expect(m.kind === 'agent' && m.control).toMatchObject({ kind: 'team', picks: [{ agent: 'planner' }, { agent: 'seo' }] });
  c.approveTeam(t.id, ['planner', 'seo']); // the card can be approved
  expect(thread(t.id).phase).toBe('planning');
});

test('two bad teams in a row wait for the user with no card to approve', async () => {
  const bad = ark({ team: [{ agent: 'ghost', reason: 'boo' }], leftOut: '' });
  runner.reply(MANAGER, bad, bad);
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(runner.turns).toHaveLength(2);
  expect(thread(t.id).status).toBe('waiting');
  expect(last(t.id)).toMatchObject({ kind: 'note', text: expect.stringContaining('did not give Ark a valid instruction') });
  expect(store.messages(t.id).filter((m) => m.kind === 'agent').every((m) => m.kind === 'agent' && !m.control)).toBe(true);
});

test('the handoff trigger reads the last request, not the turn total', async () => {
  const big = { text: TEAM, tokens: { input: 9000, cached: 0, output: 5 }, contextWindow: 1000 };
  runner.reply(MANAGER, { ...big, contextUsed: 100 }); // summed usage is 9x the window, the last request is 10%
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(runner.turns).toHaveLength(1);
  expect(thread(t.id).handoffs).toEqual({});
  runner.reply(MANAGER, { ...big, contextUsed: 600 }, 'My handoff.');
  c.send(t.id, 'Smaller, please');
  await idle();
  expect(runner.turns[2]).toMatchObject({ text: expect.stringContaining('[Ark] Your session is getting long.') });
});

test('files and tags travel with a message: images reach the agent as images, text files are pasted in', async () => {
  const t = await planning();
  runner.reply(MANAGER, ark({ ask: 'Which one?' }));
  await idle(); // the thread waits on the user
  runner.reply(MANAGER, ark({ ask: 'Thanks. Which colour?' }));
  c.send(t.id, 'Fix this #bug please', [
    { name: 'shot.png', bytes: new Uint8Array([9, 9]) },
    { name: 'notes.md', bytes: new TextEncoder().encode('# Hello') },
  ]);
  await idle();
  const turn = runner.turns.at(-1)!;
  expect(turn.text).toContain('[User] Fix this #bug please');
  expect(turn.text).toContain('(attached image: shot.png)');
  expect(turn.text).toContain('--- notes.md ---\n# Hello\n--- end of notes.md ---');
  expect(turn.images).toEqual([{ mime: 'image/png', data: Buffer.from([9, 9]).toString('base64') }]);
  expect(thread(t.id).tags).toEqual(['bug']);
  const sent = store.messages(t.id).find((m) => m.kind === 'user' && m.attachments);
  expect(sent?.kind === 'user' && sent.attachments?.map((a) => a.name)).toEqual(['shot.png', 'notes.md']);
});

test('a tag written during a turn is not lost when the turn saves', async () => {
  const t = await planning();
  await turns(2);
  c.send(t.id, 'make it #urgent');
  expect(thread(t.id).tags).toEqual(['urgent']);
  runner.reply(MANAGER, ark({ ask: 'Which colour?' }), ark({ ask: 'And the font?' }));
  await idle();
  expect(thread(t.id).tags).toEqual(['urgent']);
});

test('create takes tags from the first message, and a first message that is only a file', async () => {
  runner.reply(MANAGER, TEAM, TEAM);
  const a = create(projectId, 'Landing #web #ui');
  await idle();
  expect(thread(a.id).tags).toEqual(['web', 'ui']);
  const b = create(projectId, '', [{ name: 'mock.png', bytes: new Uint8Array([1]) }]);
  await idle();
  expect(b.title).toBe('mock.png');
  expect(runner.turns.at(-1)?.images).toHaveLength(1);
});

// ---- Build phase (step 3) ----

const BUILD_TEAM = ark({
  team: ['planner', 'developer', 'frontend', 'code-reviewer', 'security-reviewer'].map((agent) => ({ agent, reason: 'r' })),
  difficulty: 'hard', planner: 'planner', builders: ['developer', 'frontend'], codeReview: 'code-reviewer', securityReview: 'security-reviewer',
});

const PLAN = '# Plan\n## Phase 1: Setup\nCreate the app.';
const PLAN2 = `${PLAN}\n## Phase 2: API\nAdd the API.`;
const PASS = ark({ review: 'pass' });
const CHANGES = (...findings: string[]) => ark({ review: 'changes', findings });

/** A planning thread whose planner just wrote the plan: the thread waits on the plan card. */
async function planned(plan = PLAN, teamBlock = BUILD_TEAM, requirements?: import('@shared/execution').RequirementInput[], request = 'Build a landing page') {
  runner.reply(MANAGER, teamBlock);
  const t = create(projectId, request);
  await idle();
  const proposal = last(t.id);
  if (proposal.kind !== 'agent' || proposal.control?.kind !== 'team') throw new Error('missing team');
  const roles = proposal.control.roles;
  const planner = roles?.planner ?? roles?.builders[0] ?? 'planner';
  runner.reply(planner, ark({ plan: true, requirements }, plan));
  c.approveTeam(t.id, proposal.control.picks.map((p) => p.agent));
  if (proposal.control.difficulty !== 'easy') runner.reply(MANAGER, ark({ next: planner }));
  await idle();
  return t;
}
/** Resolves once `ok()` holds. */
async function until(ok: () => boolean) {
  for (let i = 0; i < 200 && !ok(); i++) await tick();
  expect(ok()).toBe(true);
}
const agentsOf = (from = 0) => runner.turns.slice(from).map((x) => x.agent);
const notes = (id: string) => store.messages(id).flatMap((m) => (m.kind === 'note' ? [m.text] : []));
const devTurns = () => runner.turns.filter((x) => x.agent === 'developer');
/** The project code consent cards of the thread, pending or not. */
const consentCards = (id: string) => store.messages(id).filter((m) => m.kind === 'approval' && m.tool === NOTES.consentTool);
const pendingConsent = (id: string) => consentCards(id).find((m) => thread(id).approvals?.includes(m.seq));
/** Waits for the thread's pending project code card and answers it. */
async function allowProjectCode(id: string, allow = true) {
  await until(() => !!pendingConsent(id));
  c.answer(id, pendingConsent(id)!.seq, allow);
}
const devCodes = () => runner.codes.filter((x) => x.id === 'developer').map((x) => x.projectCode);

const buildProof = {
  id: 'build', title: 'Build application', phase: 1, priority: 2, dependsOn: [],
  expected: 'A successful build', proof: 'check' as const, check: 'build',
};
const csvProof = {
  id: 'csv', title: 'Keep filtered rows only', phase: 1, priority: 1, dependsOn: [],
  expected: 'Exclude filtered rows', proof: 'review' as const,
};
const csvPass = ark({ review: 'pass', verified: [{ id: 'csv', detail: 'The fixture excludes hidden rows.' }] });

test('CSV recovery keeps the filters verified while the mandatory build is missing, then resumes without a write', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof, buildProof], 'Correggi il CSV, mantieni i filtri e verifica la build');
  // Unlike the legacy fixture, each simulated correction changes HEAD.
  const commit = ws.commitAll;
  ws.commitAll = async (dir, message) => (ws.headResult = await commit(dir, message));
  ws.checks = ['test'];
  const red = [{ script: 'test', ok: false, tail: 'Expected filtered rows' }];
  ws.results.push(red, red, [{ script: 'test', ok: true, tail: '' }]);
  runner.reply('developer', 'CSV', 'Format fixed', 'Filters fixed');
  runner.reply(MANAGER, 'Inspect the collection behind the exporter.');
  runner.reply('code-reviewer', csvPass, csvPass);
  runner.reply('security-reviewer', PASS, PASS);
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await idle();
  const partial = thread(id).build!.execution!;
  expect(partial.outcome).toBe('partial');
  expect(partial.requirements.map((r) => r.status)).toEqual(['verified', 'blocked']);
  expect(devTurns()[2].text).toContain('different root cause');
  expect(devTurns()[2].text).toContain('Inspect the collection behind the exporter.');
  expect(partial.attempts.filter((a) => a.kind === 'replan')).toHaveLength(1);
  expect(thread(id).build!.phases[0].checkResults).toContainEqual(expect.objectContaining({ script: 'build', outcome: 'unavailable' }));
  await expect(c.execution(id, 'confirm', 'build')).rejects.toThrow();
  ws.checks.push('build');
  runner.reply(MANAGER, 'Complete');
  await c.execution(id, 'resume');
  await idle();
  const e = thread(id).build!.execution!;
  expect(e.outcome).toBe('completed');
  expect(e.requirements[1].evidence).toMatchObject({ source: 'check', revision: ws.headResult });
  expect(e.budget.used).toBeGreaterThan(partial.budget.used);
  expect(devTurns()).toHaveLength(3);
  expect(e.attempts.every((a) => a.outcome !== 'running')).toBe(true);
});

test('legacy plan still enforces an explicit build request when the user denies project code', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, undefined, 'Please verify the build');
  ws.checks = ['build'];
  runner.reply('developer', 'Looks fine');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  await c.startDeveloper(id);
  await allowProjectCode(id, false);
  await idle();
  expect(thread(id).build?.execution?.outcome).toBe('partial');
  expect(thread(id).build?.phases[0].checkResults?.[0].outcome).toBe('denied');
  expect(ws.calls.some(([op]) => op === 'runChecks')).toBe(false);
  await c.execution(id, 'cancel');
  expect(thread(id).build?.execution?.outcome).toBe('cancelled');
  await expect(c.execution(id, 'resume')).rejects.toThrow();
});

test('manual evidence survives restart and cannot be accepted for a different HEAD', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [{ ...csvProof, proof: 'manual' }]);
  runner.reply('developer', 'Please inspect the CSV.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  await c.startDeveloper(id);
  await idle();
  const first = ws.headResult;
  c.stopAll();
  store.recover();
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => undefined });
  ws.headResult = 'new';
  await expect(c.execution(id, 'confirm', 'csv')).rejects.toThrow(/revision changed/);
  ws.headResult = first;
  runner.reply(MANAGER, 'Confirmed');
  await c.execution(id, 'confirm', 'csv');
  await idle();
  expect(thread(id).build!.execution!.requirements[0].evidence).toMatchObject({ source: 'user', revision: first });
  expect(thread(id).phase).toBe('done');
});

test('a late change during the summary cannot publish stale success', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof]);
  runner.reply('developer', 'Done');
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  await c.startDeveloper(id);
  await until(() => runner.turns.at(-1)?.agent === MANAGER);
  ws.headResult = 'changed';
  runner.reply(MANAGER, 'Success on stale revision');
  await idle();
  expect(thread(id).build?.execution?.outcome).toBe('partial');
  expect(store.messages(id).some((m) => m.kind === 'agent' && m.text === 'Success on stale revision')).toBe(false);
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Verified on the new revision');
  await c.execution(id, 'resume');
  await idle();
  expect(thread(id).build?.execution).toMatchObject({ outcome: 'completed', reviewedRevision: 'changed' });
  expect(devTurns()).toHaveLength(1);
});

test('a consultation has its own read-only session, returns to the builder and shares the step budget', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof]);
  runner.reply('developer', ark({ delegate: { agent: 'frontend', mode: 'consult', task: 'Check the filter', requirements: ['csv'] } }), 'Done');
  runner.reply('frontend', 'Filter the source first');
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Complete');
  await c.startDeveloper(id);
  await idle();
  const e = thread(id).build!.execution!;
  expect(e.outcome).toBe('completed');
  expect(e.budget.used).toBe(7);
  expect(e.delegations[1]).toMatchObject({ mode: 'consult', to: 'frontend', status: 'done' });
  expect(runner.starts.find((a) => a.id === 'frontend')?.permissions).toBe('read-only');
  expect(devTurns()[1].text).toContain('Filter the source first');
});

test('an updated user request realigns evidence before a new verification', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof]);
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  c.send(id, 'Verify the build, too.');
  runner.reply('developer', 'Initial change', 'Added test');
  runner.reply(MANAGER, ark({ align: [csvProof, buildProof] }));
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  await idle();
  const e = thread(id).build!.execution!;
  expect(e.attempts.map((a) => a.kind)).toEqual(['develop', 'replan', 'develop', 'verify', 'review', 'review']);
  expect(e.requirements[1].status).toBe('blocked');
  expect(e.outcome).toBe('partial');
});

const alignCard = (id: string) => store.messages(id).find((m) => m.kind === 'approval' && m.tool === NOTES.alignTool && thread(id).approvals?.includes(m.seq));

for (const allow of [false, true]) {
  test(`dropping an approved requirement mid-build waits for the user (${allow ? 'allow' : 'deny'})`, async () => {
    const { id } = await planned(PLAN, BUILD_TEAM, [csvProof, buildProof]);
    await c.startDeveloper(id);
    await until(() => devTurns().length === 1);
    c.send(id, 'Keep the header row as well.');
    runner.reply('developer', 'Initial change', 'Header kept');
    runner.reply(MANAGER, ark({ align: [csvProof] }));
    await until(() => !!alignCard(id));
    const card = alignCard(id)!;
    expect(card.kind === 'approval' ? card.detail : '').toContain('build (Build application): removed');
    runner.reply('code-reviewer', csvPass);
    runner.reply('security-reviewer', PASS);
    runner.reply(MANAGER, 'Done');
    c.answer(id, alignCard(id)!.seq, allow);
    await idle();
    const build = thread(id).build!.execution!.requirements.find((r) => r.id === 'build')!;
    if (allow) expect(build.status).toBe('superseded');
    else expect(build).toMatchObject({ proof: 'check', check: 'build' });
    if (!allow) expect(build.status).not.toBe('superseded');
    expect(thread(id).projectCode).toBeUndefined(); // the decision is not remembered as project code consent
  });
}

test('a refused delegation stops on a committed revision that the user can resume', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof]);
  const commit = ws.commitAll;
  ws.commitAll = async (dir, message) => { ws.changesResult = []; return commit(dir, message); };
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  ws.changesResult = ['src/export.ts']; // the builder's edits, not committed yet
  runner.reply('developer', ark({ delegate: { agent: 'ghost', mode: 'consult', task: 'Check the filter', requirements: ['csv'] } }));
  await idle();
  expect(thread(id).build!.execution!.outcome).toBe('partial');
  expect(ws.calls.some((x) => x[0] === 'commitAll' && String(x[2]).endsWith('(before consulting)'))).toBe(true);
  runner.reply('developer', 'Continued without the consultation');
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done');
  await c.execution(id, 'resume');
  await idle();
  expect(thread(id).build!.execution!.outcome).toBe('completed');
});

test('an exhausted shared budget stops before dispatch and only the user may extend it', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof]);
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  await c.pause(id);
  const t = thread(id);
  const e = t.build!.execution!;
  expect(e.uncertainWrite).toBe(true);
  e.budget.limit = e.budget.used;
  store.save(t);
  await expect(c.execution(id, 'resume')).rejects.toThrow(/budget/);
  await c.execution(id, 'extend');
  expect(thread(id).build!.execution!.budget.limit).toBe(21);
  await expect(c.execution(id, 'extend')).rejects.toThrow();
  runner.reply('developer', 'Reviewed previous changes');
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done');
  await c.execution(id, 'resume');
  await idle();
  expect(thread(id).build!.execution!.outcome).toBe('completed');
});

test('a later phase cannot write until its prerequisite has real evidence', async () => {
  const { id } = await planned(PLAN2, BUILD_TEAM, [buildProof, { ...csvProof, phase: 2, dependsOn: ['build'] }]);
  runner.reply('developer', 'Initial phase', 'Dependent changes');
  runner.reply('code-reviewer', PASS, PASS, csvPass);
  runner.reply('security-reviewer', PASS, PASS, PASS);
  runner.reply(MANAGER, 'Complete');
  await c.startDeveloper(id);
  await idle();
  expect(thread(id).build?.execution?.outcome).toBe('partial');
  expect(devTurns()).toHaveLength(1);
  ws.checks = ['build'];
  await c.execution(id, 'resume');
  await allowProjectCode(id);
  await idle();
  expect(devTurns()).toHaveLength(2);
  expect(thread(id).phase).toBe('done');
});

test('denied effects are not proposed again with a different description or shell', async () => {
  const { id, devChat } = await developing();
  const request = { engine: 'claude' as const, tool: 'Bash', cwd: thread(id).build!.worktree, input: { command: 'npm ci', description: 'Setup' } };
  runner.emit(devChat, { type: 'approval', id: 'one', tool: 'Bash', detail: 'npm ci', request });
  c.answer(id, thread(id).approvals![0], false);
  runner.emit(devChat, { type: 'approval', id: 'two', tool: 'PowerShell', detail: 'npm ci', request: { ...request, tool: 'PowerShell', input: { description: 'Retry', command: 'npm.cmd ci' } } });
  expect(thread(id).approvals).toEqual([]);
  expect(runner.answers.at(-1)).toEqual([devChat, 'two', false]);
});

test('a user exclusion filters automatic checks and the developer instructions', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof], 'Keep the filters. Non eseguire npm run build.');
  ws.checks = ['build', 'test'];
  runner.reply('developer', 'Done');
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done');
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await idle();
  expect(ws.calls.filter(([op]) => op === 'runChecks')).toEqual([['runChecks', thread(id).build!.worktree, ['test']]]);
  expect(devTurns()[0].text).toContain('from the worktree root: npm run test.');
});

test('unknown model price blocks a paid turn until the user removes the spending limit', async () => {
  const { id } = await planned(PLAN, BUILD_TEAM, [csvProof]);
  await expect(c.startDeveloper(id, -1)).rejects.toThrow();
  await c.startDeveloper(id, 1);
  await idle();
  expect(devTurns()).toHaveLength(0);
  expect(thread(id).build!.execution!.blocker?.reason).toMatch(/price/);
  await c.execution(id, 'remove-cost-limit');
  runner.reply('developer', 'Done');
  runner.reply('code-reviewer', csvPass);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done');
  await c.execution(id, 'resume');
  await idle();
  expect(thread(id).phase).toBe('done');
});

test('new sessions default to Auto and progress from team to finished build without manual gates', async () => {
  runner.reply(MANAGER, BUILD_TEAM, ark({ next: 'planner' }), 'Done.');
  runner.reply('planner', ark({ plan: true }, PLAN));
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  const t = c.create(projectId, 'Build a small feature');
  await idle();
  expect(thread(t.id)).toMatchObject({ permissionMode: 'auto', phase: 'done' });
  expect(agentsOf()).toEqual([MANAGER, MANAGER, 'planner', 'developer', 'code-reviewer', 'security-reviewer', MANAGER]);
});

test('a planner restricted during the Head turn waits for manual build approval in an Auto thread', async () => {
  runner.reply(MANAGER, BUILD_TEAM);
  const { id } = c.create(projectId, 'Build a small feature');
  await turns(2);
  c.setAgentPermissionMode(id, 'planner', 'ask');
  runner.reply('planner', ark({ plan: true }, PLAN));
  runner.reply(MANAGER, ark({ next: 'planner' }));
  await idle();
  expect(thread(id)).toMatchObject({ status: 'waiting', phase: 'planning', permissionMode: 'auto' });
  expect(runner.codes.at(-1)).toMatchObject({ id: 'planner', mode: 'ask' });
  expect(devTurns()).toHaveLength(0);
});

test('a pending limit card cannot restore Codex after individual access is lowered', async () => {
  const { id } = await planned();
  await c.setPermissionMode(id, 'full');
  runner.reply('developer', new LimitError('usage limit reached', 'claude'));
  await c.startDeveloper(id);
  await until(() => thread(id).limitCard !== undefined);
  const seq = thread(id).limitCard!;
  expect(last(id)).toMatchObject({ kind: 'limit', engines: ['claude', 'codex'] });
  c.setAgentPermissionMode(id, 'developer', 'auto');
  expect(() => c.continueAfterLimit(id, seq, { engine: 'codex', model: 'gpt-6', effort: 'high' }, 'Continue')).toThrow('Pick an engine');
  expect(thread(id).limitCard).toBe(seq);
});

test('policy changes stop active sessions, expire approvals and persist the effective mode', async () => {
  const { id, devChat } = await developing();
  runner.emit(devChat, { type: 'approval', id: 'pending', tool: 'Bash', detail: 'npm ci' });
  const card = store.messages(id).findLast((m) => m.kind === 'approval')!;
  await c.setPermissionMode(id, 'auto');
  expect(thread(id)).toMatchObject({ permissionMode: 'auto', status: 'idle', approvals: [] });
  expect(runner.stopped).toContain(devChat);
  expect(() => c.answer(id, card.seq, true)).toThrow('no longer pending');
  await expect(c.setPermissionMode(id, 'unknown')).rejects.toThrow('Invalid permission mode');
});

test('a policy change keeps the card the thread waits on, and its cursors', async () => {
  const { id } = await planned();
  const before = thread(id);
  expect(before.status).toBe('waiting');
  await c.setPermissionMode(id, 'full');
  expect(thread(id)).toMatchObject({ permissionMode: 'full', status: 'waiting', cursors: before.cursors });
  expect(thread(id).waitingOn).toBe(before.waitingOn);
});

test('Auto: a developer check command is allowed only after consent; sensitive and unstructured requests still ask', async () => {
  const { id } = await planned();
  await c.setPermissionMode(id, 'auto');
  await c.startDeveloper(id); // no checks yet: no consent card
  await until(() => devTurns().length === 1);
  expect(consentCards(id)).toHaveLength(0);
  const chat = devTurns()[0].chatId;
  const cwd = thread(id).build!.worktree;
  const bash = (rid: string, command: string) =>
    runner.emit(chat, { type: 'approval', id: rid, tool: 'Bash', detail: command, request: { engine: 'claude', tool: 'Bash', input: { command }, cwd } });
  bash('before', 'npm test');
  expect(runner.answers).not.toContainEqual([chat, 'before', true]);
  expect(thread(id).approvals).toHaveLength(1);
  // The developer added a test script: Ark asks before its first check run.
  ws.checks = ['test'];
  runner.reply('developer', 'Built.');
  await allowProjectCode(id);
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(ws.calls).toContainEqual(['runChecks', cwd, ['test']]);
  bash('after', 'npm test');
  expect(runner.answers).toContainEqual([chat, 'after', true]);
  bash('install', 'npm ci');
  runner.emit(chat, { type: 'approval', id: 'spoof', tool: 'Bash', detail: 'npm test' });
  expect(thread(id).approvals).toHaveLength(2);
  expect(runner.answers).not.toContainEqual([chat, 'install', true]);
});

test('a plan without phase headings gets one correction and is not written', async () => {
  const t = await planning();
  runner.reply(MANAGER, ark({ next: 'planner' }));
  runner.reply('planner', ark({ plan: true }, '# Plan\nJust build it.'), ark({ plan: true }, PLAN));
  await idle();
  const planner = runner.turns.filter((x) => x.agent === 'planner');
  expect(planner).toHaveLength(2);
  expect(planner[1].text).toContain('ark block: plan has no "## Phase N: <title>" headings');
  const first = store.messages(t.id).find((m) => m.kind === 'agent' && m.agent === 'planner');
  expect(first?.kind === 'agent' && first.control).toBeUndefined();
  expect(readFileSync(join(root, 'data', 'threads', t.id, 'plan.md'), 'utf8')).toBe(PLAN);
  expect(thread(t.id).status).toBe('waiting');
});

test('startDeveloper refuses a project without a commit and leaves the thread in planning', async () => {
  const { id } = await planned();
  ws.headResult = undefined;
  await expect(c.startDeveloper(id)).rejects.toThrow('The project needs a Git repository with at least one commit');
  expect(store.get(id)!.phase).toBe('planning');
});

test('startDeveloper refuses a project folder inside another repository and leaves the thread in planning', async () => {
  const { id } = await planned();
  ws.notRoots.push(join(root, 'app'));
  await expect(c.startDeveloper(id)).rejects.toThrow('The project folder must be the root of its Git repository');
  expect(thread(id).phase).toBe('planning');
  expect(ws.calls.some((x) => x[0] === 'addWorktree')).toBe(false);
});

test('a leftover worktree folder that is not a repository root is not taken for a made worktree', async () => {
  const { id } = await planned();
  const wt = join(worktrees, id.slice(0, 8));
  mkdirSync(wt, { recursive: true });
  ws.notRoots.push(wt);
  await c.startDeveloper(id);
  expect(ws.calls.filter((x) => x[0] === 'addWorktree')).toHaveLength(1);
});

test('a second startDeveloper while one is in flight is rejected', async () => {
  const { id } = await planned();
  const first = c.startDeveloper(id);
  await expect(c.startDeveloper(id)).rejects.toThrow('The developer is already starting');
  await first;
  expect(thread(id).phase).toBe('build');
});

test('startDeveloper creates the worktree, commits the plan, adds missing roles and starts phase 1', async () => {
  const { id } = await planned();
  const projectDir = join(root, 'app');
  await c.startDeveloper(id);
  expect(ws.calls.find((x) => x[0] === 'addWorktree')).toEqual(['addWorktree', projectDir, join(worktrees, id.slice(0, 8)), expect.stringMatching(/^ark\//)]);
  const wt = join(worktrees, id.slice(0, 8));
  const date = new Date().toLocaleDateString('sv-SE');
  expect(readFileSync(join(wt, 'docs', 'plans', `${date}-build-a-landing-page.md`), 'utf8')).toBe(PLAN);
  expect(ws.calls).toContainEqual(['commitAll', wt, 'docs: plan for Build a landing page']);
  expect(notes(id)).toContainEqual(expect.stringMatching(
    /^Building on branch ark\/build-a-landing-page-[\w-]{8} from abcdef0\. Uncommitted changes in the project are not included\.$/));
  expect(store.get(id)!.team).toEqual(expect.arrayContaining(['developer', 'code-reviewer', 'security-reviewer']));
  await until(() => runner.turns.at(-1)?.agent === 'developer');
  expect(runner.started.at(-1)!.id).toBe('developer');
  expect(thread(id)).toMatchObject({ phase: 'build', status: 'running', speaking: 'developer' });
  expect(thread(id).build).toMatchObject({ worktree: wt, current: 0, phases: [{ title: 'Setup', step: 'develop', base: 'abcdef0123456789' }] });
});

test('a deleted builder cannot fall back to a built-in agent', async () => {
  const { id } = await planned();
  const noRoles = { get: (a: string) => a === 'developer' ? undefined : catalog.get(a), list: catalog.list };
  const c2 = new Conductor({ head: () => HEAD, store, catalog: noRoles, runner, workspace: ws, worktrees, windows: () => undefined });
  await expect(c2.startDeveloper(id)).rejects.toThrow('developer is no longer in the catalog.');
});

test('startDeveloper refuses a developer without build permissions', async () => {
  const { id } = await planned();
  const readOnly = { get: (a: string) => (a === 'developer' ? { ...catalog.get(a)!, permissions: 'read-only' as const } : catalog.get(a)), list: catalog.list };
  const c2 = new Conductor({ head: () => HEAD, store, catalog: readOnly, runner, workspace: ws, worktrees, windows: () => undefined });
  await expect(c2.startDeveloper(id)).rejects.toThrow('developer can no longer change files.');
  expect(thread(id).phase).toBe('planning');
});

test('a phase runs develop, checks, code review, security review, then the summary', async () => {
  const { id } = await planned();
  ws.checks = ['typecheck', 'test'];
  const from = runner.turns.length;
  runner.reply('developer', 'Built the app.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'All done: branch ready.');
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await idle();
  expect(agentsOf(from)).toEqual(['developer', 'code-reviewer', 'security-reviewer', MANAGER]);
  const [dev, code, sec, pm] = runner.turns.slice(from);
  expect(dev.text).toContain('[Ark] You start phase 1/1.');
  expect(dev.text).not.toContain('[User]');
  expect(code.text).toContain('Do a code review of this phase.');
  expect(code.text).toContain('diff --git a/x b/x');
  expect(sec.text).toContain('Do a security review of this phase.');
  expect(pm.text).toContain('The build is finished.');
  expect(pm.text).toContain('- Setup: 0 review notes, commit sssssss');
  expect(pm.text).toContain('Developer (haiku): 10 in / 5 out');
  const wt = join(worktrees, id.slice(0, 8));
  expect(ws.calls).toContainEqual(['commitAll', wt, 'ark: phase 1 - Setup']);
  expect(ws.calls).toContainEqual(['runChecks', wt, ['typecheck', 'test']]);
  expect(store.messages(id).some((m) => m.kind === 'phase' && m.index === 0)).toBe(true);
  expect(notes(id)).toContain('Checks passed: typecheck, test.');
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'idle' });
  expect(thread(id).build!.phases[0]).toMatchObject({ step: 'done', checks: ['typecheck', 'test'], commit: 'sssssssssss2' });
  expect(thread(id).tasks).toMatchObject([{ title: 'Phase 1: Setup', status: 'done', note: 'Built', phase: '1:0', doneAt: expect.any(Number) }]);
});

test('a project without checks says so', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await idle();
  expect(notes(id)).toContain('No checks found (npm check scripts, ruff or pytest).');
});

test('red checks send the developer back in the same session with the failure tail', async () => {
  const { id } = await planned();
  ws.checks = ['test'];
  ws.results.push([{ script: 'test', ok: false, tail: '1 failed: expected 2' }]);
  runner.reply('developer', 'v1', 'v2');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await idle();
  const dev = devTurns();
  expect(dev).toHaveLength(2);
  expect(dev[1].chatId).toBe(dev[0].chatId);
  expect(dev[1].text).toContain('These checks failed');
  expect(dev[1].text).toContain('1 failed: expected 2');
  expect(notes(id)).toContain('Checks failed: test.');
  expect(thread(id).phase).toBe('done');
});

test('review findings reach the developer after both reviews, in its next turn', async () => {
  const { id } = await planned();
  const from = runner.turns.length;
  runner.reply('developer', 'v1', 'v2');
  runner.reply('code-reviewer', CHANGES('Rename x to count'), PASS);
  runner.reply('security-reviewer', CHANGES('Escape the input'), PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await idle();
  expect(agentsOf(from)).toEqual(['developer', 'code-reviewer', 'security-reviewer', 'developer', 'code-reviewer', 'security-reviewer', MANAGER]);
  const dev = devTurns();
  expect(dev[1].chatId).toBe(dev[0].chatId);
  expect(dev[1].text).toContain('Rename x to count');
  expect(dev[1].text).toContain('Escape the input');
  expect(dev[1].text).toContain('The reviewers asked for changes');
  expect(thread(id).build!.phases[0]).toMatchObject({ notes: 2, rounds: 1, step: 'done' });
});

/** A one-phase build whose code reviewer never agrees: blocked after two rounds, the manager asked the user. */
async function blocked() {
  const t = await planned();
  runner.reply('developer', 'v1', 'v2', 'v3');
  runner.reply('code-reviewer', CHANGES('Add tests'), CHANGES('Add more tests'), CHANGES('Still no tests'));
  runner.reply('security-reviewer', PASS, PASS, PASS);
  runner.reply(MANAGER, ark({ ask: 'The tests are still open. Skip them?' }));
  await c.startDeveloper(t.id);
  await idle();
  return t;
}

test('two rounds without agreement give the manager a blocked note and the thread waits', async () => {
  const { id } = await blocked();
  expect(devTurns()).toHaveLength(3);
  const pm = runner.turns.at(-1)!;
  expect(pm.agent).toBe(MANAGER);
  expect(pm.text).toContain('Phase "Setup" is blocked after 2 rounds.');
  expect(pm.text).toContain('- Still no tests');
  expect(thread(id)).toMatchObject({ status: 'waiting', waitingOn: MANAGER, phase: 'build' });
  expect(thread(id).build!.phases[0].step).toBe('blocked');
});

test('the user reply unblocks the phase', async () => {
  const { id } = await blocked();
  const dev0 = devTurns()[0].chatId;
  runner.reply('developer', 'Skipped the tests.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  c.send(id, 'Yes, skip them');
  await idle();
  const dev = devTurns().at(-1)!;
  expect(dev.chatId).toBe(dev0);
  expect(dev.text).toContain('[User] Yes, skip them');
  expect(dev.text).toContain('The user replied (above). Continue the phase.');
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'idle' });
});

test('a message sent while the Head asks about a blocked phase is answered without a second message', async () => {
  const { id } = await planned();
  runner.reply('developer', 'v1', 'v2', 'v3', 'Skipped the tests.');
  runner.reply('code-reviewer', CHANGES('Add tests'), CHANGES('Add more tests'), CHANGES('Still no tests'), PASS);
  runner.reply('security-reviewer', PASS, PASS, PASS, PASS);
  await c.startDeveloper(id);
  await until(() => runner.turns.at(-1)?.agent === MANAGER);
  c.send(id, 'Skip the tests');
  runner.reply(MANAGER, ark({ ask: 'The tests are still open. Skip them?' }), 'Done.');
  await idle();
  expect(devTurns()).toHaveLength(4);
  expect(devTurns()[3].text).toContain('[User] Skip the tests');
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'idle' });
});

test('a message sent while a review card holds the start is answered once the card is denied', async () => {
  const easy = ark({ team: [{ agent: 'developer', reason: 'r' }], difficulty: 'easy', builders: ['developer'] });
  const t = await planned('## Phase 1: Fix\na', easy);
  const start = c.startDeveloper(t.id);
  await tick();
  const card = last(t.id);
  expect(card).toMatchObject({ kind: 'approval', tool: 'a build without a code review' });
  c.send(t.id, 'Pick the security reviewer for this');
  runner.reply(MANAGER, ark({ ask: 'Create a reviewer first?' }));
  c.answer(t.id, card.seq, false);
  await expect(start).rejects.toThrow('The build did not start');
  await idle();
  expect(runner.turns.at(-1)).toMatchObject({ agent: MANAGER, text: expect.stringContaining('[User] Pick the security reviewer for this') });
  expect(thread(t.id)).toMatchObject({ phase: 'planning', status: 'waiting' });
});

test('a builder set to Codex outside Full access stops the start before any worktree is made', async () => {
  agents = agents.map((a) => (a.id === 'developer' ? { ...a, engine: { kind: 'model', engine: 'codex', model: 'gpt-5' } } : a));
  const { id } = await planned();
  await expect(c.startDeveloper(id)).rejects.toThrow('developer runs on Codex, which can build only in Full access');
  expect(ws.calls.some(([name]) => name === 'addWorktree')).toBe(false);
  expect(thread(id).phase).toBe('planning');
});

test('answering a card nothing waits on any more drops it from the pending list', async () => {
  const t = create(projectId, 'Hi');
  runner.reply(MANAGER, TEAM);
  await idle();
  const seq = last(t.id).seq;
  store.save({ ...thread(t.id), approvals: [seq] });
  expect(() => c.answer(t.id, seq, true)).toThrow('This request is no longer pending');
  expect(thread(t.id).approvals).toEqual([]);
});

test('red checks after two rounds block on the failed scripts', async () => {
  const { id } = await planned();
  ws.checks = ['lint', 'test'];
  const red = [{ script: 'lint', ok: true, tail: '' }, { script: 'test', ok: false, tail: 'boom' }];
  ws.results.push(red, red, red);
  runner.reply('developer', 'v1', 'v2', 'v3');
  runner.reply(MANAGER, ark({ ask: 'Tests keep failing. How to continue?' }));
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await idle();
  expect(runner.turns.at(-1)!.text).toMatch(/blocked after 2 rounds\. Open points:\n- test\n/);
  expect(thread(id)).toMatchObject({ status: 'waiting', waitingOn: MANAGER });
});

test('reviewer sessions are stopped after their reply; the developer session at phase end', async () => {
  const { id } = await planned(PLAN2);
  runner.reply('developer', 'phase 1', 'phase 2');
  runner.reply('code-reviewer', PASS, PASS);
  runner.reply('security-reviewer', PASS, PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await idle();
  const reviews = runner.turns.filter((x) => x.agent.endsWith('-reviewer')).map((x) => x.chatId);
  expect(new Set(reviews).size).toBe(4);
  expect(runner.stopped).toEqual(expect.arrayContaining(reviews));
  const dev = devTurns();
  expect(dev[1].chatId).not.toBe(dev[0].chatId);
  expect(dev[1].text).toContain('You start phase 2/2.');
  expect(dev[1].text).toContain('Earlier phases:\n- Setup');
  expect(runner.stopped).toEqual(expect.arrayContaining([dev[0].chatId, dev[1].chatId]));
  expect(thread(id).phase).toBe('done');
});

test('only the developer starts with build permissions; reviewers in the worktree and the manager in the project read-only', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await idle();
  const wt = join(worktrees, id.slice(0, 8));
  const byId = (a: string) => runner.starts.filter((s) => s.id === a);
  expect(byId('developer')).toEqual([{ id: 'developer', dir: wt, permissions: 'build' }]);
  expect(byId('code-reviewer')).toEqual([{ id: 'code-reviewer', dir: wt, permissions: 'read-only' }]);
  expect(byId('security-reviewer')).toEqual([{ id: 'security-reviewer', dir: wt, permissions: 'read-only' }]);
  expect(byId(MANAGER).every((s) => s.dir === join(root, 'app') && s.permissions === 'read-only')).toBe(true);
  expect(byId('planner')).toEqual([{ id: 'planner', dir: join(root, 'app'), permissions: 'read-only' }]);
  expect(runner.started.find((a) => a.id === 'developer')!.prompt).toContain('You are the builder of this phase.');
});

/** A build whose developer turn is pending; returns the thread id and the developer's chat. */
async function developing() {
  const { id } = await planned();
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  return { id, devChat: devTurns()[0].chatId };
}

test('outside Full access a builder never runs on a Codex choice, and its limit card offers only Claude', async () => {
  const { id } = await planned();
  store.save({ ...thread(id), choices: { developer: { engine: 'codex', model: 'gpt-6', effort: 'high' } } }); // picked while it was planning
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  expect(runner.choices[runner.started.findLastIndex((a) => a.id === 'developer')]).toBeUndefined();
  runner.reply('developer', new LimitError('usage limit reached', 'claude'));
  await until(() => thread(id).limitCard !== undefined);
  expect(last(id)).toMatchObject({ kind: 'limit', agent: 'developer', engines: ['claude'], suggestion: { engine: 'claude' } });
  expect(() => c.continueAfterLimit(id, thread(id).limitCard!, { engine: 'codex', model: 'gpt-6', effort: 'high' }, 'go')).toThrow('Pick an engine');
});

test('an approval event adds a card and answer reaches the runner', async () => {
  const { id, devChat } = await developing();
  runner.emit(devChat, { type: 'approval', id: 'r1', tool: 'Bash', detail: 'npm ci' });
  const card = store.messages(id).findLast((m) => m.kind === 'approval')!;
  expect(card).toMatchObject({ kind: 'approval', agent: 'developer', tool: 'Bash', detail: 'npm ci' });
  expect(store.get(id)!.approvals).toEqual([card.seq]);
  c.answer(id, card.seq, true);
  expect(runner.answers).toEqual([[devChat, 'r1', true]]);
  expect(store.get(id)!.approvals).toEqual([]);
  expect(last(id)).toMatchObject({ kind: 'decision', target: card.seq, allow: true });
  expect(() => c.answer(id, card.seq, true)).toThrow('This request is no longer pending');
});

test('an approval from a chat no thread owns is ignored', async () => {
  const { id } = await developing();
  const before = store.messages(id).length;
  runner.emit('nobody', { type: 'approval', id: 'r1', tool: 'Bash', detail: 'rm -rf /' });
  expect(store.messages(id)).toHaveLength(before);
});

test('answering after the turn ended throws "This request is no longer pending"', async () => {
  const { id, devChat } = await developing();
  runner.emit(devChat, { type: 'approval', id: 'r1', tool: 'Bash', detail: 'npm ci' });
  const card = store.messages(id).findLast((m) => m.kind === 'approval')!;
  runner.reply('developer', 'Done.');
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(store.get(id)!.approvals).toEqual([]);
  expect(() => c.answer(id, card.seq, true)).toThrow('This request is no longer pending');
  expect(runner.answers).toEqual([]);
});

test('pause drops pending approvals', async () => {
  const { id, devChat } = await developing();
  runner.emit(devChat, { type: 'approval', id: 'r1', tool: 'Bash', detail: 'npm ci' });
  const card = store.messages(id).findLast((m) => m.kind === 'approval')!;
  await c.pause(id);
  expect(thread(id)).toMatchObject({ status: 'idle', approvals: [] });
  expect(runner.stopped).toContain(devChat);
  expect(() => c.answer(id, card.seq, false)).toThrow('This request is no longer pending');
});

test('a message during a running build turn does not redirect the turn', async () => {
  const { id, devChat } = await developing();
  ws.checks = ['test'];
  ws.results.push([{ script: 'test', ok: false, tail: 'red' }]);
  c.send(id, 'Use tabs, please');
  for (let i = 0; i < 5; i++) await tick();
  expect(runner.stopped).not.toContain(devChat);
  expect(thread(id)).toMatchObject({ status: 'running', speaking: 'developer' });
  expect(devTurns()).toHaveLength(1);
  runner.reply('developer', 'v1', 'v2');
  await allowProjectCode(id); // the checks appeared during the turn: asked before Ark runs them
  await until(() => devTurns().length === 2);
  expect(devTurns()[1].chatId).toBe(devChat);
  expect(devTurns()[1].text).toContain('[User] Use tabs, please');
});

test('a stopped developer needs an explicit reconciliation before a fresh session, even on an unstructured plan', async () => {
  const { id, devChat } = await developing();
  runner.reply('developer', new Error('timed out'));
  await idle();
  expect(last(id)).toMatchObject({ kind: 'note', text: 'Developer stopped: timed out' });
  expect(thread(id).status).toBe('error');
  expect(runner.stopped).toContain(devChat);
  runner.reply('developer', 'Back on it.');
  c.send(id, 'Try again');
  expect(devTurns()).toHaveLength(1);
  await c.execution(id, 'resume');
  await until(() => devTurns().length === 2);
  const retry = devTurns()[1];
  expect(retry.chatId).not.toBe(devChat);
  expect(retry.text).toContain('You start phase 1/1.');
  expect(retry.text).toContain('[User] Try again');
  expect(retry.text).toContain('The user replied (above).');
});

test('a start that failed after the worktree was made resumes in it on the next try', async () => {
  const { id } = await planned();
  ws.commitError = new Error('Please tell me who you are');
  await expect(c.startDeveloper(id)).rejects.toThrow('Please tell me who you are');
  expect(thread(id).phase).toBe('planning');
  await c.startDeveloper(id);
  expect(thread(id).phase).toBe('build');
  expect(ws.calls.filter((x) => x[0] === 'addWorktree')).toHaveLength(1);
  expect(ws.calls.filter((x) => x[0] === 'commitAll')).toHaveLength(2);
});

test('a git failure after a developer turn is noted as the build, not the developer, and keeps its session', async () => {
  const { id, devChat } = await developing();
  ws.commitError = new Error('pre-commit hook failed');
  runner.reply('developer', 'Done.');
  await idle();
  expect(last(id)).toMatchObject({ kind: 'note', text: 'The build stopped: pre-commit hook failed' });
  expect(thread(id).status).toBe('error');
  expect(runner.stopped).not.toContain(devChat);
});

/** A thread whose first build went through and whose Head of Staff wrote the summary. */
async function finished(plan = PLAN, teamBlock = BUILD_TEAM) {
  const t = await planned(plan, teamBlock);
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(t.id);
  await idle();
  expect(thread(t.id)).toMatchObject({ phase: 'done', status: 'idle' });
  return t;
}
const said = (text: string) => runner.turns.filter((x) => x.text.includes(text)).length;

test('a message to a finished build reaches the Head of Staff, and the build stays recorded', async () => {
  const { id } = await finished();
  const build = thread(id).build;
  const from = runner.turns.length;
  runner.reply(MANAGER, 'It is on the branch.');
  c.send(id, 'Where is it?');
  await idle();
  expect(agentsOf(from)).toEqual([MANAGER]);
  expect(runner.turns.at(-1)!.text).toContain('[User] Where is it?');
  expect(runner.turns.at(-1)!.text).toContain(NOTES.followUp);
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'waiting', build });
  expect(notes(id).join('\n')).not.toContain('start a new thread');
});

test('a message during the summary turn is delivered once, after the summary', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  await c.startDeveloper(id);
  await until(() => runner.turns.at(-1)?.agent === MANAGER);
  const from = runner.turns.length - 1;
  c.send(id, 'Also a footer?');
  expect(notes(id).join('\n')).not.toContain('start a new thread');
  runner.reply(MANAGER, 'Done.', 'A footer needs a new plan.');
  await idle();
  expect(agentsOf(from)).toEqual([MANAGER, MANAGER]);
  expect(runner.turns[from].text).toContain('The build is finished.');
  expect(runner.turns.at(-1)!.text).toContain('[User] Also a footer?');
  expect(said('Also a footer?')).toBe(1);
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'waiting' });
});

test('a message from the summary survives a restart and reaches the Head of Staff once', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  await c.startDeveloper(id);
  await until(() => runner.turns.at(-1)?.agent === MANAGER);
  c.send(id, 'Also a footer?');
  runner.reply(MANAGER, 'Done.');
  await until(() => runner.turns.at(-1)?.text.includes('Also a footer?') ?? false); // the follow-up turn, never answered
  c.stopAll();
  store.recover();
  const c2 = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => undefined });
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'idle' });
  const from = runner.turns.length;
  runner.reply(MANAGER, 'Here you go.');
  c2.send(id, 'Any news?');
  await idle();
  expect(agentsOf(from)).toEqual([MANAGER]);
  const text = runner.turns.at(-1)!.text;
  expect(text.split('Also a footer?')).toHaveLength(2);
  expect(text).toContain('[User] Any news?');
  c2.stopAll();
});

test('a legacy finished thread whose worktree is gone still answers, read-only in the project', async () => {
  const t = store.create(projectId, 'Old');
  store.save({ ...t, phase: 'done', status: 'idle', team: ['project-manager', 'developer'], cursors: { 'project-manager': 0 },
    build: { worktree: join(root, 'gone'), branch: 'ark/old', plan: 'p', phases: [{ title: 'A', text: 'a', step: 'done', rounds: 0, notes: 0, open: 0 }], current: 0, removed: true } });
  runner.reply(MANAGER, 'It was merged long ago.');
  c.send(t.id, 'What happened here?');
  await idle();
  expect(runner.starts.at(-1)).toEqual({ id: MANAGER, dir: join(root, 'app'), permissions: 'read-only' });
  expect(runner.turns.at(-1)!.text).toContain('[User] What happened here?');
  expect(thread(t.id)).toMatchObject({ phase: 'done', status: 'waiting', build: { removed: true } });
});

const FOOTER = '# Plan\n## Phase 1: Footer\nAdd a footer.';

test('the summary reads the Git state and offers only its actions; it runs none of them', async () => {
  const asked: string[] = [];
  c.stopAll();
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => undefined,
    gitState: async (t) => (asked.push(t.id), ['Branch ark/x.', 'Uncommitted files in the worktree: 2.', 'Commits not pushed: 1 (never pushed; a push would go to origin).']) });
  const { id } = await finished();
  const summary = runner.turns.findLast((x) => x.agent === MANAGER)!.text;
  expect(summary).toContain('Git:\n- Branch ark/x.\n- Uncommitted files in the worktree: 2.\n- Commits not pushed: 1 (never pushed; a push would go to origin).');
  expect(summary).toContain(NOTES.gitOffer);
  expect(asked).toEqual([id]);
  // Ark's own build commits only: the summary commits, merges and pushes nothing
  expect(ws.calls.filter((x) => x[0] === 'commitAll').map((x) => x[2])).toEqual(['docs: plan for Build a landing page', 'ark: phase 1 - Setup']);
});

test('a Git state that cannot be read leaves it out of the summary', async () => {
  c.stopAll();
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => undefined, gitState: async () => { throw new Error('no git'); } });
  await finished();
  expect(runner.turns.findLast((x) => x.agent === MANAGER)!.text).not.toContain('Git:');
});

test('a message during the Git status await is answered after the summary', async () => {
  let release!: () => void;
  let entered = false;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  c.stopAll();
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => undefined,
    gitState: async () => { entered = true; await gate; return []; } });
  const { id } = await planned();
  runner.reply('developer', 'Built.'); runner.reply('code-reviewer', PASS); runner.reply('security-reviewer', PASS);
  await c.startDeveloper(id);
  await until(() => entered);
  const before = runner.turns.length;
  c.send(id, 'Also add a footer?');
  runner.reply(MANAGER, 'Summary.', 'We can plan the footer.');
  release();
  await idle();
  const turns = runner.turns.slice(before).filter((x) => x.agent === MANAGER);
  expect(turns).toHaveLength(2);
  expect(turns[0].text).not.toContain('Also add a footer?');
  expect(turns[1].text).toContain('Also add a footer?');
});

test('a fresh reviewer receives middle user requests within the budget', async () => {
  const { id } = await planned();
  for (let i = 0; i < 12; i++) store.append(id, { kind: 'user', text: `Requirement ${i}` });
  runner.reply('developer', 'Built.'); runner.reply('code-reviewer', PASS); runner.reply('security-reviewer', PASS); runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id); await idle();
  const review = runner.turns.find((x) => x.agent === 'code-reviewer')!.text;
  expect(review).toContain('- Requirement 1\n');
  expect(review).toContain('Requirement 11');
});

test('a reviewer is told when request context was truncated', async () => {
  const { id } = await planned();
  store.append(id, { kind: 'user', text: 'x'.repeat(3000) });
  runner.reply('developer', 'Built.'); runner.reply('code-reviewer', PASS); runner.reply('security-reviewer', PASS); runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id); await idle();
  expect(runner.turns.find((x) => x.agent === 'code-reviewer')!.text).toContain('Some user requests were omitted or truncated');
});

test('plan creation refuses a junction leading outside the worktree', async () => {
  const { id } = await planned();
  const wt = join(worktrees, id.slice(0, 8));
  const outside = join(root, 'outside');
  mkdirSync(wt, { recursive: true }); mkdirSync(outside);
  symlinkSync(outside, join(wt, 'docs'), 'junction');
  ws.currentBranch = branchName(thread(id).title, id);
  await expect(c.startDeveloper(id)).rejects.toThrow(/link|junction/i);
  expect(existsSync(join(outside, 'plans'))).toBe(false);
});

test('a restart during the summary turn: the summary leaves out the later messages, which the Head answers once after it', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  await c.startDeveloper(id);
  await until(() => runner.turns.at(-1)?.agent === MANAGER); // the summary turn, never answered
  c.send(id, 'Also a footer?');
  c.stopAll();
  store.recover();
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => undefined });
  const from = runner.turns.length;
  runner.reply(MANAGER, 'Summary again.', 'A footer needs a new plan.');
  c.send(id, 'Any news?');
  await idle();
  expect(agentsOf(from)).toEqual([MANAGER, MANAGER]);
  const [summary, follow] = runner.turns.slice(from);
  expect(summary.text).toContain('The build is finished.');
  expect(summary.text).not.toContain('Also a footer?');
  expect(summary.text).not.toContain('Any news?');
  expect(follow.text).toContain('[User] Also a footer?');
  expect(follow.text).toContain('[User] Any news?');
  expect(said('Also a footer?')).toBe(1);
  expect(said('Any news?')).toBe(1);
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'waiting' });
});

test('a new cycle refuses all uncommitted changes, including an existing plan', async () => {
  const { id } = await finished();
  runner.reply(MANAGER, ark({ plan: true }, FOOTER));
  c.send(id, 'Please add a footer');
  await idle();
  const commits = ws.calls.filter((x) => x[0] === 'commitAll').length;
  ws.changesResult = ['src/stray.ts'];
  await expect(c.startDeveloper(id)).rejects.toThrow(NOTES.worktreeDirty(['src/stray.ts']));
  expect(ws.calls.filter((x) => x[0] === 'commitAll')).toHaveLength(commits);
  expect(thread(id).phase).toBe('planning');
  ws.changesResult = [`docs/plans/${new Date().toLocaleDateString('sv-SE')}-build-a-landing-page-2.md`]; // a start that failed after writing it
  await expect(c.startDeveloper(id)).rejects.toThrow(NOTES.worktreeDirty(ws.changesResult));
  expect(ws.calls.filter((x) => x[0] === 'commitAll')).toHaveLength(commits);
});

test('a follow-up refuses a switched or detached worktree before writing a plan', async () => {
  const { id } = await finished();
  runner.reply(MANAGER, ark({ plan: true }, FOOTER));
  c.send(id, 'Please add a footer');
  await idle();
  const commits = ws.calls.filter((x) => x[0] === 'commitAll').length;
  for (const branch of ['other-branch', null]) {
    ws.currentBranch = branch;
    await expect(c.startDeveloper(id)).rejects.toThrow(/worktree.*branch/i);
    expect(ws.calls.filter((x) => x[0] === 'commitAll')).toHaveLength(commits);
  }
});

test('a follow-up plan uses a new path when the original filename already exists', async () => {
  const { id } = await finished();
  const wt = thread(id).build!.worktree;
  const existing = join(wt, 'docs', 'plans', `${new Date().toLocaleDateString('sv-SE')}-build-a-landing-page-2.md`);
  writeFileSync(existing, 'Existing user plan');
  runner.reply(MANAGER, ark({ plan: true }, FOOTER));
  c.send(id, 'Please add a footer');
  await idle();
  await c.startDeveloper(id);
  expect(readFileSync(existing, 'utf8')).toBe('Existing user plan');
  expect(thread(id).build!.plan).not.toBe(existing);
  expect(readFileSync(thread(id).build!.plan, 'utf8')).toBe(FOOTER);
});

test('the first build also preserves an existing plan filename', async () => {
  const { id } = await planned();
  const dir = join(worktrees, id.slice(0, 8), 'docs', 'plans');
  mkdirSync(dir, { recursive: true });
  const existing = join(dir, `${new Date().toLocaleDateString('sv-SE')}-build-a-landing-page.md`);
  writeFileSync(existing, 'Existing user plan');
  ws.currentBranch = branchName(thread(id).title, id);
  await c.startDeveloper(id);
  expect(readFileSync(existing, 'utf8')).toBe('Existing user plan');
  expect(thread(id).build!.plan).not.toBe(existing);
  expect(readFileSync(thread(id).build!.plan, 'utf8')).toBe(PLAN);
});

test('a fresh reviewer gets the user request and the builder report, not the planning transcript', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built the hero; typecheck passes.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await idle();
  for (const who of ['code-reviewer', 'security-reviewer']) {
    const text = runner.turns.find((x) => x.agent === who)!.text;
    expect(text).toContain("The user's requests, oldest first:\n- Build a landing page");
    expect(text).toContain("The builder's report:\nBuilt the hero; typecheck passes.");
    expect(text).not.toContain('[Planner]');
  }
});

test('reviews of a hard thread run one level up, unless the reviewer model is locked', async () => {
  const sec = agents.findIndex((a) => a.id === 'security-reviewer');
  agents[sec] = { ...agents[sec], engine: { kind: 'model', engine: 'codex', model: 'gpt-locked' } };
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await idle();
  const started = (who: string) => runner.started.findLast((a) => a.id === who)!;
  expect([started('code-reviewer').tier, started('code-reviewer').engine]).toEqual(['heavy', { kind: 'engine', engine: 'codex' }]);
  expect([started('security-reviewer').tier, started('security-reviewer').engine]).toEqual(['standard', { kind: 'model', engine: 'codex', model: 'gpt-locked' }]);
  expect(started('developer').engine).toEqual({ kind: 'model', engine: 'claude', model: 'opus' }); // locked builder unchanged
});

test('reviews of an easy thread stay at the standard level', async () => {
  const t = await planned('## Phase 1: Fix\na', EASY);
  store.save({ ...thread(t.id), waived: ['security'] });
  runner.reply('developer', 'Fixed.');
  runner.reply('code-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(t.id);
  await idle();
  expect(runner.started.findLast((a) => a.id === 'code-reviewer')!.tier).toBe('standard');
});

test('a minor phase runs its builder and reviewer light, and at normal weight once it is sent back', async () => {
  for (const id of ['developer', 'code-reviewer', 'security-reviewer']) {
    const i = agents.findIndex((a) => a.id === id);
    agents[i] = { ...agents[i], lock: false };
  }
  const t = await planned('## Phase 1: Fix the typo [minor]\na', ark({
    team: ['developer', 'code-reviewer', 'security-reviewer'].map((agent) => ({ agent, reason: 'r' })), difficulty: 'easy',
    builders: ['developer'], codeReview: 'code-reviewer', securityReview: 'security-reviewer',
  }));
  runner.reply('developer', 'Fixed.', 'Fixed again.');
  runner.reply('code-reviewer', CHANGES('src/a.ts: still misspelled'), PASS);
  runner.reply('security-reviewer', PASS, PASS); // both reviews run each round
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(t.id);
  await idle();
  const tiers = (id: string) => runner.started.filter((a) => a.id === id).map((a) => a.tier);
  expect(tiers('developer')).toEqual(['standard', 'light', 'standard']); // the easy plan, then the two build rounds
  expect(tiers('code-reviewer')).toEqual(['light', 'standard']);
  expect(tiers('security-reviewer')).toEqual(['standard', 'standard']); // a minor size never lightens the security review
  expect(thread(t.id).build!.phases[0]).toMatchObject({ size: 'minor', rounds: 1, step: 'done' });
  // the Head of Staff's summary carries the quality report
  const summary = runner.turns.findLast((x) => x.agent === MANAGER)!.text;
  expect(summary).toContain('Quality per token');
  expect(summary).toContain('Fix the typo [minor');
  expect(summary).toContain('"Fix the typo" was sized minor but was sent back 1 time');
});

test('a locked builder keeps its session when a minor phase is sent back: its model does not change', async () => {
  const t = await planned('## Phase 1: Fix the typo [minor]\na', EASY); // the seed developer's model is locked
  store.save({ ...thread(t.id), waived: ['security'] });
  runner.reply('developer', 'Fixed.', 'Fixed again.');
  runner.reply('code-reviewer', CHANGES('src/a.ts: still misspelled'), PASS);
  runner.reply(MANAGER, 'Done.');
  const before = runner.started.filter((a) => a.id === 'developer').length;
  await c.startDeveloper(t.id);
  await idle();
  expect(runner.started.filter((a) => a.id === 'developer').length - before).toBe(1); // one build session for both rounds
  expect(runner.turns.filter((x) => x.agent === 'developer').length).toBeGreaterThanOrEqual(2);
});

test('member handoffs return to the Head of Staff after the relay limit', async () => {
  runner.reply(MANAGER, ark({ team: [{ agent: 'planner', reason: 'r' }, { agent: 'seo', reason: 'r' }] }), ark({ next: 'planner' }), ark({ ask: 'Shall we go on?' }));
  runner.reply('planner', ark({ next: 'seo' }), ark({ next: 'seo' }));
  runner.reply('seo', ark({ next: 'planner' }), ark({ next: 'planner' }));
  const t = c.create(projectId, 'Plan a page', [], 'auto');
  await idle();
  const order = runner.turns.map((x) => x.agent);
  expect(order).toEqual([MANAGER, MANAGER, 'planner', 'seo', 'planner', MANAGER]);
  expect(runner.turns[3].text).toContain(NOTES.handedOff('planner'));
  expect(runner.turns.at(-1)!.text).toContain(NOTES.relayLimit);
  expect(thread(t.id).status).toBe('waiting');
});

test('a follow-up change plans and builds a new cycle in the same worktree, after a restart, keeping the first', async () => {
  const { id } = await finished();
  const first = thread(id).build!;
  c.stopAll();
  store.recover();
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => undefined });
  runner.reply(MANAGER, ark({ next: 'planner' }));
  runner.reply('planner', ark({ plan: true }, FOOTER));
  c.send(id, 'Please add a footer');
  await idle();
  expect(thread(id)).toMatchObject({ phase: 'planning', status: 'waiting', build: first });
  ws.headResult = 'fedcba9876543210'; // the worktree moved on since the project
  ws.checks = ['test'];
  const from = runner.turns.length;
  runner.reply('developer', 'Footer built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Footer done.');
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await idle();
  expect(agentsOf(from)).toEqual(['developer', 'code-reviewer', 'security-reviewer', MANAGER]);
  expect(ws.calls.filter((x) => x[0] === 'addWorktree')).toHaveLength(1);
  const b = thread(id).build!;
  expect(b).toMatchObject({ worktree: first.worktree, branch: first.branch, cycle: 2, current: 0, previous: [{ plan: first.plan, phases: first.phases }] });
  expect(b.previous?.[0].reviewContext).toEqual(first.reviewContext);
  expect(b.reviewContext).toMatchObject({ roles: { codeReview: 'code-reviewer', securityReview: 'security-reviewer' }, waived: [] });
  expect(b.phases).toEqual([expect.objectContaining({ title: 'Footer', step: 'done', base: 'fedcba9876543210', checks: ['test'] })]);
  expect(b.plan).not.toBe(first.plan);
  expect(readFileSync(b.plan, 'utf8')).toBe(FOOTER);
  expect(readFileSync(first.plan, 'utf8')).toBe(PLAN);
  expect(ws.calls).toContainEqual(['runChecks', first.worktree, ['test']]);
  expect(notes(id)).toContainEqual(`Continuing on branch ${first.branch} in its worktree, from fedcba9.`);
  expect(store.messages(id).filter((m) => m.kind === 'phase')).toEqual([
    expect.objectContaining({ index: 0 }), expect.objectContaining({ index: 0, cycle: 2 }),
  ]);
  expect(store.messages(id).find((m) => m.kind === 'phase')).not.toHaveProperty('cycle');
  expect(thread(id)).toMatchObject({ phase: 'done', status: 'idle', permissionMode: 'ask' });
});

test('each new cycle asks again for a review the user waived before', async () => {
  const easy = ark({ team: [{ agent: 'developer', reason: 'r' }], difficulty: 'easy', builders: ['developer'] });
  const t = await planned('## Phase 1: Fix\na', easy);
  const starting = c.startDeveloper(t.id);
  await tick();
  c.answer(t.id, last(t.id).seq, true);
  await tick();
  c.answer(t.id, last(t.id).seq, true);
  await starting;
  runner.reply('developer', 'done');
  runner.reply(MANAGER, 'summary');
  await idle();
  expect(thread(t.id)).toMatchObject({ phase: 'done', waived: ['code', 'security'] });
  runner.reply(MANAGER, ark({ plan: true }, '## Phase 1: More\nb'));
  c.send(t.id, 'One more fix');
  await idle();
  expect(thread(t.id).phase).toBe('planning');
  const again = c.startDeveloper(t.id);
  await tick();
  expect(last(t.id)).toMatchObject({ kind: 'approval', tool: 'a build without a code review' });
  expect(thread(t.id).waived).toBeUndefined();
  c.answer(t.id, last(t.id).seq, false);
  await expect(again).rejects.toThrow('The build did not start: there is no code review.');
  expect(thread(t.id)).toMatchObject({ phase: 'planning', build: { phases: [{ title: 'Fix', step: 'done' }] } });
});

test('an Auto follow-up plan starts the next cycle by itself', async () => {
  const { id } = await finished();
  await c.setPermissionMode(id, 'auto');
  runner.reply(MANAGER, ark({ plan: true }, FOOTER), 'Footer done.');
  runner.reply('developer', 'Footer built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  c.send(id, 'Please add a footer');
  await until(() => thread(id).build?.cycle === 2);
  await idle();
  expect(thread(id)).toMatchObject({ phase: 'done', build: { cycle: 2, phases: [{ title: 'Footer', step: 'done' }] } });
});

test('a removed worktree blocks the next cycle and is never recreated', async () => {
  const { id } = await finished();
  c.worktreeRemoved(id);
  runner.reply(MANAGER, ark({ plan: true }, FOOTER));
  c.send(id, 'Please add a footer');
  await idle();
  const commits = ws.calls.filter((x) => x[0] === 'commitAll').length;
  await expect(c.startDeveloper(id)).rejects.toThrow("This thread's worktree was removed, so Ark cannot build here again. Start a new thread for further changes.");
  expect(ws.calls.filter((x) => x[0] === 'addWorktree')).toHaveLength(1);
  expect(ws.calls.filter((x) => x[0] === 'commitAll')).toHaveLength(commits);
  expect(thread(id)).toMatchObject({ phase: 'planning', build: { removed: true, phases: [{ title: 'Setup' }] } });
});

test('a missing worktree folder blocks the next cycle and is never recreated', async () => {
  const { id } = await finished();
  const wt = thread(id).build!.worktree;
  rmSync(wt, { recursive: true, force: true });
  runner.reply(MANAGER, ark({ plan: true }, FOOTER));
  c.send(id, 'Please add a footer');
  await idle();
  await expect(c.startDeveloper(id)).rejects.toThrow(`This thread's worktree is missing (${wt}). Ark does not recreate it: restore it, or start a new thread for further changes.`);
  expect(existsSync(wt)).toBe(false);
  expect(ws.calls.filter((x) => x[0] === 'addWorktree')).toHaveLength(1);
  expect(thread(id).phase).toBe('planning');
});

// A user message written during the build always reaches the developer (spec §8.2): never only the transcript.
const userTurn = (text: string, msg: string) => {
  expect(text).toContain(`[User] ${msg}`);
  expect(text).toContain('The user replied (above). Continue the phase.');
};

test('pause during review then resume: the developer reads the message, then checks and both reviews run again', async () => {
  const { id, devChat } = await developing();
  const from = runner.turns.length - 1;
  runner.reply('developer', 'v1');
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  await c.pause(id);
  expect(thread(id).status).toBe('idle');
  runner.reply('developer', 'Switched to X.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  c.send(id, 'Use X instead');
  await idle();
  expect(agentsOf(from)).toEqual(['developer', 'code-reviewer', 'developer', 'code-reviewer', 'security-reviewer', MANAGER]);
  expect(devTurns()[1].chatId).toBe(devChat);
  userTurn(devTurns()[1].text, 'Use X instead');
  expect(ws.calls.filter((x) => x[0] === 'runChecks')).toHaveLength(2);
  expect(thread(id)).toMatchObject({ phase: 'done', build: { phases: [{ rounds: 0, step: 'done' }] } });
});

test('a message during a review that passes reaches the developer before the phase ends', async () => {
  const { id, devChat } = await developing();
  const from = runner.turns.length - 1;
  runner.reply('developer', 'v1');
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  c.send(id, 'Also add a footer');
  runner.reply('developer', 'Added the footer.');
  runner.reply('code-reviewer', PASS, PASS);
  runner.reply('security-reviewer', PASS, PASS);
  runner.reply(MANAGER, 'Done.');
  await idle();
  expect(agentsOf(from)).toEqual(['developer', 'code-reviewer', 'security-reviewer', 'developer', 'code-reviewer', 'security-reviewer', MANAGER]);
  expect(devTurns()[1].chatId).toBe(devChat);
  userTurn(devTurns()[1].text, 'Also add a footer');
  expect(thread(id)).toMatchObject({ phase: 'done', build: { phases: [{ rounds: 0, step: 'done' }] } });
});

test('a message during a developer turn whose checks and reviews pass still reaches the developer', async () => {
  const { id } = await developing();
  c.send(id, 'Keep it short');
  runner.reply('developer', 'v1', 'Shortened.');
  runner.reply('code-reviewer', PASS, PASS);
  runner.reply('security-reviewer', PASS, PASS);
  runner.reply(MANAGER, 'Done.');
  await idle();
  expect(devTurns()).toHaveLength(2);
  userTurn(devTurns()[1].text, 'Keep it short');
  expect(thread(id).phase).toBe('done');
});

test('a message sent during Start developer reaches the first developer turn, without the planning transcript', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  const start = c.startDeveloper(id);
  c.send(id, 'Use pnpm, not npm');
  await start;
  await idle();
  expect(devTurns()).toHaveLength(1);
  userTurn(devTurns()[0].text, 'Use pnpm, not npm');
  expect(devTurns()[0].text).toContain('You start phase 1/1.');
  expect(devTurns()[0].text).not.toContain('[User] Build a landing page');
  expect(thread(id).phase).toBe('done');
});

test('a turn records how the windows moved', async () => {
  const resetsAt = Math.floor(Date.now() / 1000) + 3600;
  const at = (usedPct: number) => ({ fiveHour: { usedPct, resetsAt, minutes: 300 } });
  windows = () => at(41);
  runner.reply(MANAGER, TEAM);
  const origTurn = runner.turn;
  runner.turn = (...a: Parameters<typeof origTurn>) => {
    const p = origTurn(...a);
    windows = () => at(44); // the usage moves while the turn runs
    return p;
  };
  const t = create(projectId, 'Build a landing page');
  await idle();
  expect(thread(t.id).windows?.claude?.fiveHour).toEqual({ from: 41, to: 44, resetsAt });
});

test('a session records the actual engine and leaves a note before the reply', async () => {
  runner.reports = { engine: 'codex', rerouted: true };
  runner.reply(MANAGER, TEAM);
  const t = create(projectId, 'Build a landing page');
  await idle();
  const msgs = store.messages(t.id);
  const i = msgs.findIndex((m) => m.kind === 'note' && m.text === 'Head of Staff runs on Codex (haiku).');
  expect(i).toBeGreaterThan(-1);
  expect(msgs[i + 1].kind).toBe('agent');
  expect(thread(t.id).assignments?.[MANAGER]).toEqual({ engine: 'codex', model: 'haiku' });
  expect(msgs[i + 1]).toMatchObject({ engine: 'codex' });
});

/** Windows at `pct` (live), and a planner that is `planner` with `patch` applied, for the routing tests. */
const hot = (pct: number) => ({ fiveHour: { usedPct: pct, resetsAt: Math.floor(Date.now() / 1000) + 3600, minutes: 300 } });
function withPlanner(patch: Partial<AgentDef>) {
  c.stopAll();
  const cat = { ...catalog, get: (id: string) => (id === 'planner' ? { ...SEED_AGENTS.find((a) => a.id === 'planner')!, ...patch } : catalog.get(id)) };
  c = new Conductor({ head: () => HEAD, store, catalog: cat, runner, workspace: ws, worktrees, windows: () => windows() });
}
const plannerStarts = () => runner.started.filter((a) => a.id === 'planner').length;
const plannerChats = () => runner.turns.filter((x) => x.agent === 'planner').map((x) => x.chatId);
const twoPlannerTurns = () => {
  runner.reply(MANAGER, ark({ next: 'planner' }), ark({ next: 'planner' }), ark({ ask: 'Done?' }));
  runner.reply('planner', 'one', 'two');
};

test('a live Auto session stays stable when capacity changes', async () => {
  await planning();
  const orig = runner.turn;
  runner.turn = (...a: Parameters<typeof orig>) => {
    const p = orig(...a);
    if (runner.turns.at(-1)!.agent === 'planner') windows = () => hot(95); // Claude fills up while the planner is live
    return p;
  };
  twoPlannerTurns();
  await idle();
  expect(plannerStarts()).toBe(1);
  expect(runner.stopped).not.toContain(plannerChats()[0]);
});

test('a Codex session is retained when Claude capacity becomes available', async () => {
  await planning();
  let pct = 95;
  windows = () => hot(pct);
  runner.reports = { engine: 'codex', rerouted: true };
  const orig = runner.turn;
  runner.turn = (...a: Parameters<typeof orig>) => {
    const p = orig(...a);
    if (runner.turns.at(-1)!.agent === 'planner') {
      pct = 40;
      runner.reports = { engine: 'claude', rerouted: false };
    }
    return p;
  };
  twoPlannerTurns();
  await idle();
  expect(plannerStarts()).toBe(1);
  expect(runner.stopped).not.toContain(plannerChats()[0]);
});

test.each([
  ['model-pinned', { engine: { kind: 'model', engine: 'claude', model: 'opus' } } as Partial<AgentDef>],
  ['heavy', { tier: 'heavy' } as Partial<AgentDef>],
])('a %s agent keeps its session at 90%%', async (_n, patch) => {
  withPlanner(patch);
  await planning();
  windows = () => hot(95);
  twoPlannerTurns();
  await idle();
  expect(plannerStarts()).toBe(1);
});

test.each([
  ['heavy', { tier: 'heavy' } as Partial<AgentDef>],
  ['model-pinned', { engine: { kind: 'model', engine: 'claude', model: 'opus' } } as Partial<AgentDef>],
])('a hard turn on a %s agent keeps its session', async (_n, patch) => {
  withPlanner(patch);
  await planning();
  runner.reply(MANAGER, ark({ next: 'planner' }), ark({ next: 'planner', level: 'heavy' }), ark({ ask: 'Done?' }));
  runner.reply('planner', 'one', 'two');
  await idle();
  expect(plannerStarts()).toBe(1);
});

test('a live build session is not restarted by the 90% switch', async () => {
  const { id } = await planned();
  c.stopAll();
  const dev = { ...SEED_AGENTS.find((a) => a.id === 'developer')!, engine: { kind: 'auto' as const }, tier: 'standard' as const };
  c = new Conductor({ head: () => HEAD, store, catalog: { ...catalog, get: (a: string) => (a === 'developer' ? dev : catalog.get(a)) }, runner, workspace: ws, worktrees, windows: () => windows() });
  ws.checks = ['test'];
  ws.results.push([{ script: 'test', ok: false, tail: '1 failed' }]);
  windows = () => hot(95);
  runner.reply('developer', 'v1', 'v2');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await idle();
  expect(runner.started.filter((a) => a.id === 'developer')).toHaveLength(1);
});

test('an auto agent that cannot move to Codex keeps its session', async () => {
  await planning();
  windows = () => hot(95); // startAgent reports engine claude, not rerouted
  twoPlannerTurns();
  await idle();
  expect(plannerStarts()).toBe(1);
});

test('worktreeRemoved marks the build and emits', async () => {
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await idle();
  expect(thread(id).phase).toBe('done');
  expect(thread(id).build?.removed).toBeUndefined();
  const updates: Thread[] = [];
  c.onUpdate((u) => updates.push(u.thread));
  c.worktreeRemoved(id);
  expect(thread(id).build?.removed).toBe(true);
  expect(thread(id).build?.worktree).toBeTruthy(); // the path stays: the thread still names where it was
  expect(updates).toHaveLength(1);
  expect(updates[0].build?.removed).toBe(true);
});

test('worktreeRemoved does nothing for a thread without a build', async () => {
  const t = await planning();
  const updates: Thread[] = [];
  c.onUpdate((u) => updates.push(u.thread));
  c.worktreeRemoved(t.id);
  expect(thread(t.id).build).toBeUndefined();
  expect(updates).toHaveLength(0);
});

test('task CRUD persists and emits without starting or changing the thread', () => {
  const t = store.create(projectId, 'Board');
  store.save({ ...t, team: [MANAGER, 'planner'] });
  const updates: Thread[] = [];
  c.onUpdate((u) => updates.push(u.thread));
  c.saveTask(t.id, null, { title: '  Draft plan  ', status: 'todo', agent: 'planner' });
  const task = thread(t.id).tasks![0];
  expect(task).toMatchObject({ title: 'Draft plan', status: 'todo', agent: 'planner' });
  expect(new ThreadStore(join(root, 'data')).get(t.id)!.tasks).toEqual([task]);
  c.saveTask(t.id, task.id, { title: 'Updated plan', status: 'done' });
  expect(thread(t.id).tasks).toMatchObject([{ id: task.id, title: 'Updated plan', status: 'done', by: 'user' }]);
  c.removeTask(t.id, task.id);
  expect(thread(t.id).tasks).toEqual([]);
  expect(updates.map((u) => u.tasks?.length)).toEqual([1, 1, 0]);
  expect(thread(t.id).status).toBe('idle');
  expect(runner.started).toHaveLength(0);
  expect(store.messages(t.id)).toEqual([]);
});

test('task mutations refuse bad input, agents outside the team, unknown tasks and excess cards', () => {
  const t = store.create(projectId, 'Board');
  expect(() => c.saveTask(t.id, null, { title: 'x', status: 'todo', agent: 'planner' })).toThrow('team');
  expect(() => c.saveTask(t.id, null, { title: 'x', status: 'todo', agent: 'missing' })).toThrow('team');
  expect(() => c.saveTask(t.id, null, { title: '', status: 'todo' })).toThrow('title');
  expect(() => c.saveTask(t.id, 'missing', { title: 'x', status: 'todo' })).toThrow('Unknown task');
  expect(() => c.removeTask(t.id, 'missing')).toThrow('Unknown task');
  store.save({ ...t, tasks: Array.from({ length: 100 }, (_, i) => ({ id: `${i}`, title: 'x', status: 'todo' })) });
  expect(() => c.saveTask(t.id, null, { title: 'x', status: 'todo' })).toThrow('100 tasks');
  c.saveTask(t.id, '0', { title: 'still editable', status: 'doing' });
  expect(thread(t.id).tasks).toHaveLength(100);
});

test('task edits during a running turn survive its saves and reach the next live turn', async () => {
  const t = await planning();
  await turns(2); // manager is working on the approved team
  c.saveTask(t.id, null, { title: 'Review layout', status: 'doing', agent: 'planner' });
  const task = thread(t.id).tasks![0];
  runner.reply(MANAGER, ark({ next: 'planner' }));
  await turns(3);
  expect(thread(t.id).tasks).toEqual([task]);
  expect(runner.turns[2].text).toContain('"Review layout" | In progress | Planner (@planner)');
  c.removeTask(t.id, task.id);
  runner.reply('planner', 'Reviewed.');
  await turns(4);
  expect(thread(t.id).tasks).toEqual([]);
  expect(runner.turns[3].text).not.toContain('Review layout');
  expect(runner.turns[3].text).toContain('Current task board: no tasks');
});

test('fresh build sessions receive the current task board even when the transcript is skipped', async () => {
  const { id } = await planned();
  c.saveTask(id, null, { title: 'Follow the plan', status: 'todo' });
  await c.startDeveloper(id);
  await turns(4);
  expect(runner.turns.find((x) => x.agent === 'developer')?.text).toContain('"Follow the plan" | To do | Unassigned');
});

test('task edits and pending approvals survive each other during a developer turn', async () => {
  const { id, devChat } = await developing();
  runner.emit(devChat, { type: 'approval', id: 'r1', tool: 'Bash', detail: 'npm ci' });
  const card = store.messages(id).findLast((m) => m.kind === 'approval')!;
  c.saveTask(id, null, { title: 'Check layout', status: 'todo', agent: 'developer' });
  const [phaseCard, task] = thread(id).tasks!;
  expect(phaseCard).toMatchObject({ title: 'Phase 1: Setup', status: 'doing', phase: '1:0', by: 'ark' }); // Ark keeps the phase's card
  expect(thread(id)).toMatchObject({ status: 'running', speaking: 'developer', approvals: [card.seq] });
  c.answer(id, card.seq, true);
  expect(thread(id).tasks).toEqual([phaseCard, task]);
  expect(runner.answers).toEqual([[devChat, 'r1', true]]);

  runner.emit(devChat, { type: 'approval', id: 'r2', tool: 'Bash', detail: 'npm test' });
  const next = store.messages(id).findLast((m) => m.kind === 'approval')!;
  c.saveTask(id, task.id, { title: 'Check layout', status: 'doing', agent: 'developer' });
  c.removeTask(id, task.id);
  expect(thread(id).approvals).toEqual([next.seq]);
  expect(runner.stopped).not.toContain(devChat);
  runner.reply('developer', 'Built.');
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(thread(id)).toMatchObject({ tasks: [{ phase: '1:0', note: 'In code review' }], approvals: [] });
  expect(runner.turns.at(-1)?.text).not.toContain('Check layout');
});

test('the Head moves and adds cards from its ark block; the user is told, and a non-editor is ignored', async () => {
  const t = await planning();
  await turns(2); // manager is working on the approved team
  c.saveTask(t.id, null, { title: 'Draft', status: 'todo', agent: 'planner' });
  const draft = thread(t.id).tasks![0];
  expect(draft).toMatchObject({ by: 'user', createdAt: expect.any(Number) });
  runner.reply(MANAGER, ark({ next: 'planner', board: [{ set: draft.id.slice(0, 8), status: 'doing', note: 'started' }, { add: 'Review', agent: 'planner' }, { add: 'Ghost', agent: 'seo-ghost' }] }));
  await turns(3);
  expect(thread(t.id).tasks).toMatchObject([
    { title: 'Draft', status: 'doing', note: 'started', agent: 'planner', by: MANAGER, createdAt: draft.createdAt, startedAt: expect.any(Number) },
    { title: 'Review', status: 'todo', agent: 'planner', by: MANAGER },
  ]);
  const note = store.messages(t.id).findLast((m) => m.kind === 'note' && m.text.includes('updated the board'));
  expect(note).toMatchObject({ text: expect.stringContaining('Head of Staff updated the board: moved "Draft" to In progress; added "Review" (To do). Not applied: Ghost: seo-ghost is not on this team.') });
  expect(runner.turns[2].agent).toBe('planner');

  // the planner is not an editor in this thread (no planner role): its edits are dropped, and the floor goes back
  runner.reply('planner', ark({ board: [{ add: 'Sneaky' }] }));
  await turns(4);
  expect(thread(t.id).tasks).toHaveLength(2);
  expect(runner.turns[3].agent).toBe(MANAGER);
});

test('a board edit with no control gives the Head another turn instead of a correction, and only editors see how to edit', async () => {
  const t = await planning();
  await turns(2);
  expect(runner.turns[1].text).toContain('{"board":[');
  runner.reply(MANAGER, ark({ board: [{ add: 'Kick off' }] }));
  await turns(3);
  expect(thread(t.id).tasks).toMatchObject([{ title: 'Kick off', status: 'todo', by: MANAGER }]);
  expect(runner.turns[2]).toMatchObject({ agent: MANAGER });
  expect(runner.turns[2].text).toContain(NOTES.boardChanged);
  expect(thread(t.id).retried).toBe(false);
});

test('user edits keep a card\'s start time and note-less cards stay note-less', () => {
  const t = store.create(projectId, 'Board');
  store.save({ ...t, team: [MANAGER, 'planner'] });
  c.saveTask(t.id, null, { title: 'a', status: 'doing', note: 'n' });
  const a = thread(t.id).tasks![0];
  expect(a.startedAt).toBeTypeOf('number');
  c.saveTask(t.id, a.id, { title: 'a', status: 'blocked', note: 'waiting on design' });
  expect(thread(t.id).tasks![0]).toMatchObject({ status: 'blocked', note: 'waiting on design', startedAt: a.startedAt, createdAt: a.createdAt, by: 'user' });
  c.saveTask(t.id, a.id, { title: 'a', status: 'done' });
  expect(thread(t.id).tasks![0]).toMatchObject({ startedAt: a.startedAt, doneAt: expect.any(Number) });
  expect(thread(t.id).tasks![0]).not.toHaveProperty('note');
});

// ---- Project code consent, once per thread ----

const runsChecks = () => ws.calls.some((x) => x[0] === 'runChecks');
/** Replies for a build that passes every review, one developer turn per phase. */
const passingBuild = (phases = 1) => {
  runner.reply('developer', ...Array.from({ length: phases }, (_, i) => `phase ${i + 1}`));
  runner.reply('code-reviewer', ...Array(phases).fill(PASS));
  runner.reply('security-reviewer', ...Array(phases).fill(PASS));
  runner.reply(MANAGER, 'Done.');
};

test('asks once per thread before the first developer turn when the worktree has checks', async () => {
  const { id } = await planned(PLAN2);
  ws.checks = ['test'];
  passingBuild(2);
  await c.startDeveloper(id);
  await until(() => !!pendingConsent(id));
  const card = pendingConsent(id)!;
  expect(card).toMatchObject({ kind: 'approval', agent: 'developer', tool: "this repository's code", detail: NOTES.consent(['npm run test', 'npm test']) });
  expect(card.kind === 'approval' && card.detail).toBe(
    "Ark will run this repository's checks (npm run test, npm test) on your computer with your permissions, after each builder turn, for the rest of this thread. The builder can change what they run. Allow also lets the Claude builder run these commands without another card. Allow only if you would run this code yourself.");
  expect(thread(id).approvals).toEqual([card.seq]);
  expect(devCodes()).toEqual([]); // no developer session yet
  expect(runsChecks()).toBe(false);
  c.answer(id, card.seq, true);
  expect(store.messages(id)).toContainEqual(expect.objectContaining({ kind: 'decision', target: card.seq, allow: true }));
  await idle();
  expect(devCodes()).toEqual([true, true]);
  expect(ws.calls.filter((x) => x[0] === 'runChecks')).toHaveLength(2);
  expect(consentCards(id)).toHaveLength(1); // phase 2: no new card
  expect(thread(id)).toMatchObject({ projectCode: 'allowed', phase: 'done', approvals: [] });
});

test('a denial skips Ark checks and preallows nothing, and is not asked again', async () => {
  const { id } = await planned(PLAN2);
  ws.checks = ['test'];
  passingBuild(2);
  await c.startDeveloper(id);
  await allowProjectCode(id, false);
  await idle();
  expect(devCodes()).toEqual([false, false]);
  for (const d of devTurns()) {
    expect(d.text).toContain(NOTES.developDenied);
    expect(d.text).not.toContain('Ark runs these checks');
  }
  expect(runsChecks()).toBe(false);
  expect(notes(id).filter((n) => n === 'Checks not run: you did not allow project code in this thread.')).toHaveLength(2);
  expect(notes(id).some((n) => n.startsWith('Checks passed') || n.startsWith('No checks found'))).toBe(false);
  expect(agentsOf().filter((a) => a === 'code-reviewer')).toHaveLength(2); // each phase went on to the code review
  expect(consentCards(id)).toHaveLength(1);
  expect(thread(id)).toMatchObject({ projectCode: 'denied', phase: 'done' });
});

test('no checks, no card; checks added later are asked before the first check run', async () => {
  const { id } = await planned();
  runner.reply('code-reviewer', PASS);
  runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'Done.');
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  expect(consentCards(id)).toHaveLength(0);
  expect(devCodes()).toEqual([false]);
  ws.checks = ['test']; // the developer adds a package.json during its turn
  runner.reply('developer', 'Added the tests.');
  await until(() => !!pendingConsent(id));
  expect(runsChecks()).toBe(false);
  c.answer(id, pendingConsent(id)!.seq, true);
  await idle();
  expect(ws.calls).toContainEqual(['runChecks', thread(id).build!.worktree, ['test']]);
  expect(thread(id)).toMatchObject({ projectCode: 'allowed', phase: 'done' });
});

test('a consent answer whose card cannot be dropped still resumes the build', async () => {
  const { id } = await planned();
  ws.checks = ['test'];
  passingBuild();
  await c.startDeveloper(id);
  await until(() => !!pendingConsent(id));
  const seq = pendingConsent(id)!.seq;
  const save = store.save.bind(store);
  let n = 0;
  store.save = (t: Thread) => {
    if (++n === 2) throw new Error('disk full'); // the save that drops the card
    save(t);
  };
  expect(() => c.answer(id, seq, true)).toThrow('disk full');
  store.save = save;
  await idle();
  expect(thread(id)).toMatchObject({ projectCode: 'allowed', phase: 'done' });
  expect(devCodes()).toEqual([true]);
});

test('Full access asks nothing and stores nothing', async () => {
  const { id } = await planned();
  await c.setPermissionMode(id, 'full');
  ws.checks = ['test'];
  passingBuild();
  await c.startDeveloper(id);
  await idle();
  expect(consentCards(id)).toHaveLength(0);
  expect(devCodes()).toEqual([true]);
  expect(runsChecks()).toBe(true);
  expect(thread(id).projectCode).toBeUndefined();
  expect(thread(id).phase).toBe('done');
});

test('a pending consent card expires on pause and is asked again', async () => {
  const { id } = await planned();
  ws.checks = ['test'];
  await c.startDeveloper(id);
  await until(() => !!pendingConsent(id));
  const first = pendingConsent(id)!;
  await c.pause(id);
  expect(thread(id)).toMatchObject({ status: 'idle', approvals: [] });
  expect(() => c.answer(id, first.seq, true)).toThrow('This request is no longer pending');
  expect(thread(id).projectCode).toBeUndefined();
  expect(devTurns()).toHaveLength(0);
  passingBuild();
  c.send(id, 'Go on');
  await allowProjectCode(id);
  await idle();
  expect(consentCards(id)).toHaveLength(2);
  expect(thread(id)).toMatchObject({ projectCode: 'allowed', phase: 'done' });
  expect(runsChecks()).toBe(true);
});

test('switching to Full with the card pending, then back to Ask, asks again', async () => {
  const { id } = await planned();
  ws.checks = ['test'];
  await c.startDeveloper(id);
  await until(() => !!pendingConsent(id));
  const first = pendingConsent(id)!;
  await c.setPermissionMode(id, 'full');
  expect(thread(id).approvals).toEqual([]);
  expect(() => c.answer(id, first.seq, true)).toThrow('This request is no longer pending');
  await c.setPermissionMode(id, 'ask');
  expect(thread(id).projectCode).toBeUndefined();
  passingBuild();
  c.send(id, 'Go on');
  await allowProjectCode(id, false);
  await idle();
  expect(consentCards(id)).toHaveLength(2);
  expect(thread(id)).toMatchObject({ projectCode: 'denied', phase: 'done' });
  expect(runsChecks()).toBe(false);
});

test('Codex developer with consent denied: no checks, same Codex start', async () => {
  const { id } = await planned();
  runner.reports = { engine: 'codex', rerouted: false };
  ws.checks = ['test'];
  passingBuild();
  await c.startDeveloper(id);
  await allowProjectCode(id, false);
  await idle();
  expect(runner.codes.filter((x) => x.id === 'developer')).toEqual([{ id: 'developer', mode: 'ask', projectCode: false }]);
  expect(thread(id).assignments?.developer?.engine).toBe('codex');
  expect(runsChecks()).toBe(false);
  expect(notes(id)).toContain(NOTES.checksDenied);
});

// ---- Pause and permission changes stop the checks ----

const STILL_RUNNING = 'Processes started by the checks may still be running.';
/** A Full access build whose checks are running in the fake workspace, held as `hold` says. */
async function checking(hold: 'abort' | 'never' = 'abort') {
  const { id } = await planned();
  await c.setPermissionMode(id, 'full');
  ws.checks = ['test'];
  ws.hold = hold;
  runner.reply('developer', 'Built.');
  await c.startDeveloper(id);
  await until(() => !!ws.signal);
  return id;
}

test('Ark reports its own operations without an agent and clears the activity after checks stop', async () => {
  const actions: string[] = [];
  c.onActivity((_id, a) => { if (a && !a.agent) actions.push(a.action); });
  const id = await checking();
  expect(actions).toEqual(['starting', 'preparing', 'committing', 'checks']);
  expect(c.activity(id)).toEqual({ action: 'checks', since: expect.any(Number) });
  c.setAgentPermissionMode(id, 'developer', 'ask');
  expect(ws.signal!.aborted).toBe(false);
  expect(c.activity(id)?.action).toBe('checks');
  await c.pause(id);
  expect(c.activity(id)).toBeUndefined();
  expect(thread(id).agentPermissionModes).toEqual({ developer: 'ask' });
});

test('individual permissions reject outsiders, invalid values and modes above the thread ceiling', async () => {
  const { id } = await planned();
  expect(() => c.setAgentPermissionMode(id, 'unknown', 'ask')).toThrow('not on this thread');
  expect(() => c.setAgentPermissionMode(id, 'developer', 'other')).toThrow('Invalid permission');
  expect(() => c.setAgentPermissionMode(id, 'developer', 'auto')).toThrow('exceed');
  await c.setPermissionMode(id, 'auto');
  expect(() => c.setAgentPermissionMode(id, 'developer', 'full')).toThrow('exceed');
  c.setAgentPermissionMode(id, MANAGER, 'ask');
  expect(new ThreadStore(join(root, 'data')).get(id)?.agentPermissionModes).toEqual({ [MANAGER]: 'ask' });
  c.setAgentPermissionMode(id, MANAGER, null);
  expect(thread(id).agentPermissionModes).toEqual({});
  expect(thread(id).status).toBe('waiting');
});

test('an inactive member can be restricted mid-turn and uses the new mode when called next', async () => {
  const { id } = await planned();
  await c.setPermissionMode(id, 'full');
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  c.setAgentPermissionMode(id, 'code-reviewer', 'ask');
  expect(thread(id).speaking).toBe('developer');
  expect(runner.stopped).not.toContain(devTurns()[0].chatId);
  runner.reply('developer', 'Built.');
  await until(() => thread(id).speaking === 'code-reviewer');
  expect(runner.codes.at(-1)).toMatchObject({ id: 'code-reviewer', mode: 'ask' });
  expect(thread(id).agentPermissionModes).toEqual({ 'code-reviewer': 'ask' });
});

test('changing the active builder expires its approvals and stops only that session', async () => {
  const { id } = await planned();
  await c.setPermissionMode(id, 'auto');
  await c.startDeveloper(id);
  await until(() => devTurns().length === 1);
  const chat = devTurns()[0].chatId;
  const before = runner.stopped.length;
  runner.emit(chat, { type: 'approval', id: 'x', tool: 'Bash', detail: 'npm ci' });
  const seq = thread(id).approvals![0];
  c.setAgentPermissionMode(id, 'developer', 'ask');
  expect(runner.stopped.slice(before)).toEqual([chat]);
  expect(thread(id)).toMatchObject({ status: 'idle', approvals: [], permissionMode: 'auto' });
  expect(() => c.answer(id, seq, true)).toThrow('no longer pending');
  c.send(id, 'Continue');
  await c.execution(id, 'resume');
  await until(() => devTurns().length === 2);
  expect(runner.codes.at(-1)?.mode).toBe('ask');
  const cwd = thread(id).build!.worktree;
  runner.emit(devTurns()[1].chatId, { type: 'approval', id: 'y', tool: 'Edit', detail: 'edit', request: { engine: 'claude', tool: 'Edit', input: { file_path: join(cwd, 'file.ts') }, cwd } });
  expect(thread(id).approvals).toHaveLength(1);
});

test('a restricted Codex builder cannot inherit Full access through the thread', async () => {
  agents = agents.map((a) => a.id === 'developer' ? { ...a, engine: { kind: 'model', engine: 'codex', model: 'gpt-5' } } : a);
  const { id } = await planned();
  await c.setPermissionMode(id, 'full');
  c.setAgentPermissionMode(id, 'developer', 'auto');
  await expect(c.startDeveloper(id)).rejects.toThrow('only in Full access');
  expect(ws.calls.some(([name]) => name === 'addWorktree')).toBe(false);
});

test('pause waits for the checks to stop before the thread goes idle', async () => {
  const id = await checking();
  const p = c.pause(id);
  expect(ws.signal!.aborted).toBe(true);
  expect(thread(id).status).toBe('running'); // the worktree stays busy for the Git UI
  await p;
  expect(thread(id).status).toBe('idle');
  expect(notes(id)).not.toContain(STILL_RUNNING);
  await tick();
  expect(runner.turns.at(-1)?.agent).toBe('developer'); // the halted loop went no further
});

test('pause gives up waiting after checksStopMs and says so', async () => {
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => windows(), checksStopMs: 50 });
  const id = await checking('never');
  const p = c.pause(id);
  expect(thread(id).status).toBe('running');
  await p;
  expect(thread(id).status).toBe('idle');
  expect(notes(id).filter((n) => n === STILL_RUNNING)).toHaveLength(1);
});

test('pause with no checks running, or twice, resolves at once with no note', async () => {
  const { id } = await developing();
  const p = c.pause(id);
  expect(thread(id).status).toBe('idle');
  await p;
  await c.pause(id);
  expect(notes(id)).not.toContain(STILL_RUNNING);
  // Twice while the checks hang: one wait, one note.
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => windows(), checksStopMs: 50 });
  const id2 = await checking('never');
  await Promise.all([c.pause(id2), c.pause(id2)]);
  expect(thread(id2).status).toBe('idle');
  expect(notes(id2).filter((n) => n === STILL_RUNNING)).toHaveLength(1);
});

test('a permission change stops the checks too', async () => {
  const id = await checking();
  const p = c.setPermissionMode(id, 'ask');
  expect(ws.signal!.aborted).toBe(true);
  expect(thread(id)).toMatchObject({ status: 'running', permissionMode: 'ask' }); // the new mode holds at once
  await p;
  expect(thread(id)).toMatchObject({ status: 'idle', permissionMode: 'ask' });
  expect(notes(id)).not.toContain(STILL_RUNNING);
});

test('a pause during a permission change keeps the new mode', async () => {
  const id = await checking();
  const change = c.setPermissionMode(id, 'ask');
  const pause = c.pause(id);
  await Promise.all([change, pause]);
  expect(thread(id)).toMatchObject({ status: 'idle', permissionMode: 'ask' });
});

test('Ask, then Full and back to Ask while the checks stop, ends in Ask', async () => {
  const { id } = await planned();
  ws.checks = ['test'];
  ws.hold = 'abort';
  runner.reply('developer', 'Built.');
  await c.startDeveloper(id);
  await allowProjectCode(id);
  await until(() => !!ws.signal);
  const toFull = c.setPermissionMode(id, 'full');
  const back = c.setPermissionMode(id, 'ask');
  await Promise.all([toFull, back]);
  expect(thread(id)).toMatchObject({ status: 'idle', permissionMode: 'ask' });
});

test('the thread goes idle even when the late note cannot be written', async () => {
  c = new Conductor({ head: () => HEAD, store, catalog, runner, workspace: ws, worktrees, windows: () => windows(), checksStopMs: 50 });
  const id = await checking('never');
  const append = store.append.bind(store);
  store.append = (tid, m) => {
    if (m.kind === 'note' && m.text === STILL_RUNNING) throw new Error('disk full');
    return append(tid, m);
  };
  await expect(c.pause(id)).rejects.toThrow('disk full');
  expect(thread(id).status).toBe('idle');
});

test('stopAll aborts the running checks', async () => {
  const id = await checking();
  c.stopAll();
  expect(ws.signal!.aborted).toBe(true);
  expect(thread(id).status).toBe('idle');
});

test('a level is ignored for an agent whose model is locked', async () => {
  runner.reply(MANAGER, ark({ team: [{ agent: 'developer', reason: 'r' }] }));
  const t = create(projectId, 'Build');
  await idle();
  c.approveTeam(t.id, ['developer']);
  runner.reply(MANAGER, ark({ next: 'developer', level: 'light' }));
  await turns(3);
  const started = runner.started.at(-1)!;
  expect([started.id, started.tier, started.engine]).toEqual(['developer', 'heavy', { kind: 'model', engine: 'claude', model: 'opus' }]);
});

const EASY = ark({ team: [{ agent: 'developer', reason: 'fixes it' }, { agent: 'code-reviewer', reason: 'reviews' }], difficulty: 'easy', builders: ['developer'], codeReview: 'code-reviewer' });

test('an easy request goes straight to the builder, who plans read-only', async () => {
  runner.reply(MANAGER, EASY);
  const t = create(projectId, 'Fix the crash on save');
  await idle();
  c.approveTeam(t.id, ['developer', 'code-reviewer']);
  await turns(2);
  expect(runner.turns[1].agent).toBe('developer');
  expect(runner.turns[1].text).toContain(NOTES.easyPlan);
  expect(runner.starts.at(-1)).toMatchObject({ id: 'developer', permissions: 'read-only' });
  expect(thread(t.id)).toMatchObject({ difficulty: 'easy', roles: { planner: 'developer', builders: ['developer'], codeReview: 'code-reviewer' } });
});

test('a builder that cannot change files is sent back once, then the thread waits', async () => {
  const bad = ark({ team: [{ agent: 'planner', reason: 'r' }], difficulty: 'easy', builders: ['planner'] });
  runner.reply(MANAGER, bad, bad);
  const t = create(projectId, 'Fix it');
  await idle();
  expect(runner.turns[1].text).toContain('planner cannot change files, so it cannot build');
  expect(thread(t.id)).toMatchObject({ phase: 'team', status: 'waiting', team: [] });
});

test('the coordinator sees an agent created after its first turn', async () => {
  runner.reply(MANAGER, ark({ ask: 'Nobody can build. Create an agent that can.' }));
  const t = create(projectId, 'Fix it');
  await idle();
  expect(runner.turns[0].text).toContain('- developer: Developer. Writes the code, following the plan. [can change files]');
  agents.push({ ...agents.find((a) => a.id === 'developer')!, id: 'newbie', name: 'Newbie' });
  c.send(t.id, 'done');
  await turns(2);
  expect(runner.turns[1].text).toContain('- newbie: Newbie.');
});

test('a roles block during planning is checked, applied and noted', async () => {
  const t = await planning(); // team: planner, seo; no roles
  runner.reply(MANAGER, ark({ roles: { builders: ['seo'] } }), ark({ ask: 'ok?' }));
  await idle();
  expect(runner.turns.at(-1)!.text).toContain('seo cannot change files, so it cannot build');
  expect(thread(t.id).roles).toBeUndefined();
});

test('a valid change of roles is saved and noted', async () => {
  runner.reply(MANAGER, ark({ team: ['planner', 'developer', 'frontend'].map((agent) => ({ agent, reason: 'r' })), difficulty: 'hard', planner: 'planner', builders: ['developer'] }));
  const t = create(projectId, 'Build');
  await idle();
  c.approveTeam(t.id, ['planner', 'developer', 'frontend']);
  runner.reply(MANAGER, ark({ roles: { builders: ['developer', 'frontend'] } }), ark({ ask: 'ok?' }));
  await idle();
  expect(thread(t.id).roles?.builders).toEqual(['developer', 'frontend']);
  expect(store.messages(t.id).some((m) => m.kind === 'note' && m.text === 'Roles updated: Planner plans; Developer and Frontend build.')).toBe(true);
});


test('each phase is built by the builder its heading names', async () => {
  const t = await planned('## Phase 1: API (@developer)\na\n## Phase 2: UI (@frontend)\nb'); // the helper: team approved, plan written
  await c.startDeveloper(t.id);
  runner.reply('developer', 'done'); runner.reply('code-reviewer', PASS); runner.reply('security-reviewer', PASS);
  runner.reply('frontend', 'done'); runner.reply('code-reviewer', PASS); runner.reply('security-reviewer', PASS);
  runner.reply(MANAGER, 'summary');
  await idle();
  const builds = runner.starts.filter((s) => s.permissions === 'build');
  expect(builds.map((s) => s.id)).toEqual(['developer', 'frontend']);
  expect(builds.every((s) => s.dir === thread(t.id).build!.worktree)).toBe(true);
  expect(runner.started.find((a) => a.id === 'frontend' && a.prompt.includes('You are the builder of this phase.'))).toBeDefined();
  expect(thread(t.id).phase).toBe('done');
});

test('a build with no reviewer asks the user first, even in Full access', async () => {
  const t = await planned('## Phase 1: Fix\na', ark({ team: [{ agent: 'developer', reason: 'r' }], difficulty: 'easy', builders: ['developer'] }));
  await c.setPermissionMode(t.id, 'full');
  const starting = c.startDeveloper(t.id);
  await tick();
  const card = last(t.id);
  expect(card).toMatchObject({ kind: 'approval', tool: 'a build without a code review' });
  expect(ws.calls.some(([name]) => name === 'addWorktree')).toBe(false);
  c.answer(t.id, card.seq, true);
  await tick();
  c.answer(t.id, last(t.id).seq, true); // the security card
  await starting;
  expect(thread(t.id).waived).toEqual(['code', 'security']);
  expect(store.messages(t.id).some((m) => m.kind === 'note' && m.text.includes('No code review in this build. No security review in this build.'))).toBe(true);
  runner.reply('developer', 'done'); runner.reply(MANAGER, 'summary');
  await idle();
  expect(runner.turns.some((x) => x.agent === 'code-reviewer')).toBe(false);
  expect(thread(t.id).phase).toBe('done');
});

test('denying the card leaves the plan waiting and creates nothing', async () => {
  const t = await planned('## Phase 1: Fix\na', ark({ team: [{ agent: 'developer', reason: 'r' }], difficulty: 'easy', builders: ['developer'] }));
  const starting = c.startDeveloper(t.id);
  await tick();
  c.answer(t.id, last(t.id).seq, false);
  await expect(starting).rejects.toThrow('The build did not start: there is no code review.');
  expect(thread(t.id)).toMatchObject({ phase: 'planning' });
  expect(thread(t.id).build).toBeUndefined();
  expect(ws.calls.some(([name]) => name === 'addWorktree')).toBe(false);
  const again = c.startDeveloper(t.id); // Start can be pressed again: it asks again
  await tick();
  expect(last(t.id)).toMatchObject({ kind: 'approval', tool: 'a build without a code review' });
  await c.pause(t.id); // a pause drops the card
  await expect(again).rejects.toThrow('The build did not start');
  expect(thread(t.id).build).toBeUndefined();
});

test('a build cannot start once its builder is gone or read-only', async () => {
  const t = await planned('## Phase 1: Fix\na');
  agents.splice(agents.findIndex((a) => a.id === 'developer'), 1);
  await expect(c.startDeveloper(t.id)).rejects.toThrow('developer is no longer in the catalog.');
  expect(ws.calls.some(([name]) => name === 'addWorktree')).toBe(false);
});

test('a thread with no builder cannot start a build', async () => {
  const t = await planned('## Phase 1: Fix\na', TEAM); // TEAM has no roles
  await expect(c.startDeveloper(t.id)).rejects.toThrow('No agent on this thread can build.');
});

test('the second builder is not handed a user message the first one already read', async () => {
  const t = await planned('## Phase 1: API (@developer)\na\n## Phase 2: UI (@frontend)\nb');
  await c.startDeveloper(t.id);
  c.send(t.id, 'use tabs');
  runner.reply('developer', 'done'); runner.reply('code-reviewer', PASS); runner.reply('security-reviewer', PASS);
  runner.reply('frontend', 'done');
  await until(() => runner.turns.some((x) => x.agent === 'frontend'));
  const second = runner.turns.find((x) => x.agent === 'frontend')!;
  expect(second.text).not.toContain(NOTES.userFix);
});

test('build turns run at the standard level unless the model is locked', async () => {
  agents.push({ ...agents.find((a) => a.id === 'frontend')!, id: 'big', name: 'Big', engine: { kind: 'model', engine: 'claude', model: 'opus' }, lock: false });
  const block = ark({ team: ['developer', 'big'].map((agent) => ({ agent, reason: 'r' })), difficulty: 'easy', builders: ['developer', 'big'] });
  const t = await planned('## Phase 1: A (@developer)\na\n## Phase 2: B (@big)\nb', block);
  thread(t.id); store.save({ ...thread(t.id), waived: ['code', 'security'] });
  await c.startDeveloper(t.id);
  runner.reply('developer', 'done'); runner.reply('big', 'done'); runner.reply(MANAGER, 'summary');
  await idle();
  const built = (id: string) => runner.started.findLast((a) => a.id === id)!;
  expect(built('developer').engine).toEqual({ kind: 'model', engine: 'claude', model: 'opus' }); // no lock field: locked
  expect([built('big').tier, built('big').engine]).toEqual(['standard', { kind: 'engine', engine: 'claude' }]);
});

test('an old mid-build thread gets its roles from the Head of Staff on the next message', async () => {
  const t = store.create(projectId, 'Old build');
  const phase = { title: 'A', text: '## Phase 1: A', step: 'develop' as const, rounds: 0, notes: 0, open: 0, base: 'abc' };
  store.save({ ...t, phase: 'build', status: 'idle', team: ['project-manager'], build: { worktree: join(root, 'wt', 'x'), branch: 'ark/x', plan: 'p', phases: [phase], current: 0 } });
  runner.reply(MANAGER, ark({ roles: { builders: ['developer'], codeReview: 'code-reviewer', securityReview: 'security-reviewer' } }));
  runner.reply('developer', 'done'); runner.reply('code-reviewer', PASS); runner.reply('security-reviewer', PASS); runner.reply(MANAGER, 'summary');
  c.send(t.id, 'continue');
  await idle();
  expect(runner.turns[0].text).toContain(NOTES.assignRoles);
  expect(thread(t.id)).toMatchObject({ phase: 'done', roles: { builders: ['developer'] } });
  expect(thread(t.id).team).toEqual(expect.arrayContaining(['developer', 'code-reviewer', 'security-reviewer']));
});

test('a build whose reviewer left the catalog is not stuck: the next message goes to the Head of Staff', async () => {
  const t = store.create(projectId, 'Mid build');
  const phase = { title: 'A', text: '## Phase 1: A', step: 'review' as const, rounds: 0, notes: 0, open: 0, base: 'abc' };
  store.save({ ...t, phase: 'build', status: 'error', team: [MANAGER, 'developer'], roles: { builders: ['developer'], codeReview: 'gone-reviewer' }, waived: ['security'], build: { worktree: join(root, 'wt', 'y'), branch: 'ark/y', plan: 'p', phases: [phase], current: 0 } });
  runner.reply(MANAGER, ark({ ask: 'Pick another reviewer.' }));
  c.send(t.id, 'continue');
  await idle();
  expect(runner.turns[0]).toMatchObject({ agent: MANAGER });
  expect(runner.turns[0].text).toContain(NOTES.assignRoles);
  expect(thread(t.id)).toMatchObject({ phase: 'build', status: 'waiting', waitingOn: MANAGER });
});

test('when nobody can build, the old thread waits on the question and its worktree is kept', async () => {
  const t = store.create(projectId, 'Old build');
  store.save({ ...t, phase: 'build', status: 'idle', team: ['project-manager'], build: { worktree: 'w', branch: 'b', plan: 'p', phases: [{ title: 'A', text: 'a', step: 'develop', rounds: 0, notes: 0, open: 0 }], current: 0 } });
  runner.reply(MANAGER, ark({ ask: 'Create an agent that can build.' }));
  c.send(t.id, 'continue');
  await idle();
  expect(thread(t.id)).toMatchObject({ phase: 'build', status: 'waiting', waitingOn: MANAGER });
  expect(thread(t.id).build!.removed).toBeUndefined();
});

test('reports thread skill warnings as visible notes', async () => {
  runner.skillWarnings = ['i-have-adhd unavailable: not installed'];
  const t = c.create(projectId, 'style notice');
  c.send(t.id, 'hello');
  await tick();
  expect(notes(t.id)).toContain('Head of Staff: i-have-adhd unavailable: not installed');
  c.stopAll(); // the next turn starts a new session, which repeats the warning: the thread already says it
  c.send(t.id, 'again');
  await tick();
  expect(runner.turns.filter((x) => x.agent === MANAGER)).toHaveLength(2);
  expect(notes(t.id).filter((n) => n === 'Head of Staff: i-have-adhd unavailable: not installed')).toHaveLength(1);
});

const CI: Install = { dir: '', command: 'npm ci', adds: [] };
const NEW: Install = { dir: 'web', command: 'npm --prefix web install', adds: ['left-pad@1'] };
/** The builder runs on OpenRouter, without a shell, in a worktree whose checks need an install. */
async function remoteBuild(install: Install = CI, mode: 'ask' | 'auto' | 'full' = 'auto', plan?: string, requirements?: import('@shared/execution').RequirementInput[]) {
  agents = agents.map((a) => (a.id === 'developer' ? { ...a, engine: { kind: 'model', engine: 'openrouter', model: 'vendor/test' } } : a));
  ws.checks = ['test'];
  ws.installsResult = [install];
  const { id } = await planned(plan, undefined, requirements);
  if (mode !== 'ask') await c.setPermissionMode(id, mode);
  runner.reply('developer', 'Built.');
  await c.startDeveloper(id);
  return id;
}
const scriptRuns = () => ws.calls.filter(([op]) => op === 'runChecks').map(([, , scripts]) => scripts);
const installCard = (id: string) => store.messages(id).find((m) => m.kind === 'approval' && m.tool === NOTES.installTool && thread(id).approvals?.includes(m.seq));

test('a builder without a shell: Ark installs the locked dependencies after consent, before the checks', async () => {
  const id = await remoteBuild();
  await until(() => !!pendingConsent(id));
  expect(pendingConsent(id)).toMatchObject({ detail: expect.stringMatching(/npm run test, npm test.*Ark also runs npm ci.*asks again/) });
  expect(scriptRuns()).toEqual([]);
  await allowProjectCode(id);
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(scriptRuns()).toEqual([['npm ci'], ['test']]);
  expect(installCard(id)).toBeUndefined();
  expect(store.messages(id)).toContainEqual(expect.objectContaining({ kind: 'note', text: 'Installed dependencies: npm ci.' }));
});

test('a refused consent installs nothing', async () => {
  const id = await remoteBuild();
  await allowProjectCode(id, false);
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(scriptRuns()).toEqual([]);
});

test('new packages need their own card outside Full access, even after consent; the lock file is committed', async () => {
  const id = await remoteBuild(NEW);
  await allowProjectCode(id);
  await until(() => !!installCard(id));
  expect(installCard(id)).toMatchObject({ agent: 'developer', detail: expect.stringMatching(/npm --prefix web install[^]*- web: left-pad@1/) });
  expect(scriptRuns()).toEqual([]);
  c.answer(id, installCard(id)!.seq, true);
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(scriptRuns()).toEqual([['npm --prefix web install'], ['test']]);
  expect(ws.calls).toContainEqual(['ignored', thread(id).build!.worktree, 'web/node_modules/x']);
  expect(ws.calls).toContainEqual(['commitAll', thread(id).build!.worktree, 'ark: phase 1 - install dependencies']);
});

test('refused packages are not installed and the builder is told', async () => {
  const id = await remoteBuild(NEW);
  await allowProjectCode(id);
  await until(() => !!installCard(id));
  c.answer(id, installCard(id)!.seq, false);
  await until(() => devTurns().length === 2);
  expect(scriptRuns()).toEqual([]);
  expect(devTurns()[1].text).toContain('The user did not allow this install');
});

test('Full access installs new packages with no card', async () => {
  const id = await remoteBuild(NEW, 'full');
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(store.messages(id).filter((m) => m.kind === 'approval')).toEqual([]);
  expect(scriptRuns()).toEqual([['npm --prefix web install'], ['test']]);
});

test.each([
  ['a package npm cannot resolve', () => { ws.results = [[{ script: NEW.command!, ok: false, tail: 'npm error code ERESOLVE' }]]; }, [[NEW.command]], 'ERESOLVE'],
  ['node_modules in Git', () => { ws.ignoresModules = false; }, [], 'does not ignore web/node_modules'],
] as const)('%s goes back to the builder without running the checks', async (_, arrange, runs, reason) => {
  arrange();
  await remoteBuild(NEW, 'full');
  await until(() => devTurns().length === 2);
  expect(scriptRuns().slice(0, runs.length + 1)).toEqual(runs);
  expect(devTurns()[1].text).toContain(reason);
});

test.each([
  ['a failed npm ci', CI, 'npm error code EUSAGE', 'npm ci failed'],
  ['an unreachable registry', NEW, 'npm error code ENOTFOUND', 'npm --prefix web install failed'],
  ['another package manager', { dir: 'web', adds: [] }, '', "with the project's package manager"],
] as const)('%s blocks the build with no other paid turn, and resuming retries the install', async (_, install, tail, reason) => {
  if (tail) ws.results = [[{ script: (install as Install).command!, ok: false, tail }]];
  const id = await remoteBuild(install as Install, 'full', PLAN, [{ ...buildProof, id: 'test', check: 'test' }]);
  await until(() => thread(id).status === 'waiting');
  expect(devTurns()).toHaveLength(1);
  expect(thread(id).build!.execution).toMatchObject({ outcome: 'partial', blocker: { reason: expect.stringContaining(reason) } });
  if (tail) expect(store.messages(id)).toContainEqual(expect.objectContaining({ kind: 'note', text: expect.stringContaining(tail) }));
  ws.installsResult = [];
  await c.execution(id, 'resume');
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(devTurns()).toHaveLength(1);
  expect(scriptRuns().at(-1)).toEqual(['test']);
});

test('an OpenRouter reviewer is told what a cut diff hides, and so is the user', async () => {
  agents = agents.map((a) => (a.id === 'code-reviewer' ? { ...a, engine: { kind: 'model', engine: 'openrouter', model: 'vendor/test' } } : a));
  ws.diffText = 'x'.repeat(100_001);
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  runner.reply('code-reviewer', PASS);
  await c.startDeveloper(id);
  await until(() => runner.turns.at(-1)?.agent === 'security-reviewer');
  const review = (agent: string) => runner.turns.find((x) => x.agent === agent)!.text;
  expect(review('code-reviewer')).toContain('you cannot read the rest');
  expect(review('security-reviewer')).toContain('read the changed files in');
  expect(store.messages(id).filter((m) => m.kind === 'note' && m.text.includes('reviewed only the first 100,000 characters'))).toHaveLength(1);
});

test('a builder with a shell installs its own dependencies', async () => {
  ws.checks = ['test'];
  ws.installsResult = [CI];
  const { id } = await planned();
  runner.reply('developer', 'Built.');
  await c.startDeveloper(id);
  await until(() => !!pendingConsent(id));
  expect(pendingConsent(id)).toMatchObject({ detail: expect.not.stringContaining('npm ci') });
  await allowProjectCode(id);
  await until(() => runner.turns.at(-1)?.agent === 'code-reviewer');
  expect(scriptRuns()).toEqual([['test']]);
});
