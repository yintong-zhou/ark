import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import type { AgentDef } from '@shared/agent-file';
import type { PermissionMode } from '@shared/permissions';
import { AgentRunner } from '../../src/main/services/agent-runner';
import { HEAD } from '../../src/main/services/head-of-staff';
import { Conductor } from '../../src/main/services/threads/conductor';
import { ThreadStore } from '../../src/main/services/threads/store';
import { NO_HOOKS, workspace } from '../../src/main/services/threads/workspace';

const engine = { kind: 'model', engine: 'openrouter', model: 'vendor/test' } as const;
const team = ['builder', 'review', 'security'];
const agents = team.map((id): AgentDef => ({
  id, name: id, description: '', permissions: id === 'builder' ? 'build' : 'read-only',
  tier: 'standard', skills: [], prompt: id, engine,
}));
const catalog = { get: (name: string) => agents.find((a) => a.id === name), list: () => ({ agents, invalid: [] }) };
const unused = (): never => { throw new Error('Unexpected local engine'); };

function setup(root: string, permissionMode: PermissionMode = 'ask', files: Record<string, string> = { 'app.txt': 'original' }) {
  const repo = join(root, 'project');
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', ['-c', `core.hooksPath=${NO_HOOKS}`, '-C', repo, ...args], { windowsHide: true });
  git('init', '-q');
  git('config', 'user.name', 'Ark Test');
  git('config', 'user.email', 'ark@example.com');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.autocrlf', 'true');
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), contents);
  }
  git('add', '-A');
  git('commit', '-qm', 'fixture');
  const runner = new AgentRunner({
    catalog, openrouter: { configured: () => true, key: () => 'sk-or-fake' },
    skills: unused, personalSkills: unused, config: unused, engines: unused, codexModels: unused,
    tempDir: root, codexHome: '', arkCodexHome: '', env: unused, startClaude: unused, startCodex: unused, claudeLimited: () => false,
  });
  const store = new ThreadStore(join(root, 'data'));
  const worktrees = join(root, 'worktrees');
  const conductor = new Conductor({ head: () => ({ ...HEAD, engine }), store, catalog, runner, workspace, worktrees, windows: () => undefined });
  const thread = store.create(store.addProject(repo).id, 'Edit a file');
  const { id } = thread;
  store.save({ ...thread, phase: 'planning', permissionMode, team, roles: { builders: ['builder'], codeReview: 'review', securityReview: 'security' } });
  store.append(id, { kind: 'user', text: 'Change app.txt' });
  store.append(id, { kind: 'agent', agent: 'builder', text: '## Phase 1: Change app.txt\nUpdate the file.', control: { kind: 'plan' }, model: engine.model, tokens: { input: 1, cached: 0, output: 1 } });
  return { conductor, store, id, repo, worktree: join(worktrees, id.slice(0, 8)) };
}

const pass = { content: 'Reviewed.\n\n```ark\n{"review":"pass"}\n```' };

function provider() {
  const fetchFn = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchFn);
  const respond = (message: object) => fetchFn.mockResolvedValueOnce(Response.json({
    choices: [{ message }], usage: { prompt_tokens: 3, completion_tokens: 1, cost: 0.01 },
  }));
  const call = (...calls: [name: string, args: object][]) => respond({
    content: null, tool_calls: calls.map(([name, args], i) => ({ type: 'function', id: `${name}-${i}`, function: { name, arguments: JSON.stringify(args) } })),
  });
  return { fetchFn, respond, call };
}

function mockProvider() {
  const { fetchFn, respond, call } = provider();
  call(['read_file', { path: 'app.txt' }]);
  call(['edit_file', { path: 'app.txt', old_string: 'original', new_string: 'updated' }]);
  respond({ content: 'Updated app.txt.' });
  respond(pass);
  respond(pass);
  respond({ content: 'Complete.' });
  return fetchFn;
}

afterEach(() => vi.unstubAllGlobals());

test('a real thread waits for approval, edits only its Git worktree and completes both reviews with no tool access', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ark-or-build-'));
  const fetchFn = mockProvider();
  const { conductor, store, id, repo, worktree } = setup(root);
  const read = (dir: string) => readFileSync(join(dir, 'app.txt'), 'utf8');
  try {
    await conductor.startDeveloper(id);
    await vi.waitFor(() => expect(store.get(id)?.approvals).toHaveLength(1), { timeout: 8000 });
    expect(store.messages(id).at(-1)).toMatchObject({ kind: 'approval', agent: 'builder', tool: 'Edit', detail: expect.stringContaining('app.txt') });
    expect(read(worktree)).toBe('original');
    conductor.answer(id, store.get(id)!.approvals![0], true);
    await vi.waitFor(() => expect(store.get(id)?.phase).toBe('done'), { timeout: 8000 });
    expect(read(worktree)).toBe('updated');
    expect(read(repo)).toBe('original');
    expect(await workspace.changes(worktree)).toEqual([]);
    const calls = fetchFn.mock.calls.map(([, options]) => JSON.parse(String(options?.body)));
    expect(calls.map((body) => !!body.tools)).toEqual([true, true, true, false, false, false]);
    expect(calls[1].messages.at(-1)).toMatchObject({ role: 'tool', content: 'original' });
    expect(store.messages(id)).toContainEqual(expect.objectContaining({
      kind: 'agent', agent: 'builder', engine: 'openrouter', tokens: { input: 9, output: 3, cached: 0, costUsd: 0.03 },
    }));
  } finally {
    conductor.stopAll();
    rmSync(root, { force: true, recursive: true, maxRetries: 10, retryDelay: 100 });
  }
}, 25_000);

test('Full access: edits a CRLF file twice, adds a dependency Ark installs and commits, and passes the project check with no card', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ark-or-full-'));
  const { respond, call } = provider();
  const manifest = JSON.stringify({ name: 'app', private: true, scripts: { test: 'node check.js' } }, null, 2) + '\n';
  const { conductor, store, id, repo, worktree } = setup(root, 'full', {
    'app.txt': 'one\ntwo\nthree\n', 'package.json': manifest, '.gitignore': 'node_modules/\n', '.npmrc': 'audit=false\nfund=false\n',
    'dep/package.json': '{"name":"dep","version":"1.0.0"}', 'dep/index.js': 'module.exports = "TWO";\n',
    'check.js': 'if (!require("fs").readFileSync("app.txt", "utf8").includes(require("dep"))) process.exit(1);\n',
  });
  call(['read_file', { path: 'app.txt' }], ['read_file', { path: 'package.json' }]);
  call(
    ['edit_file', { path: 'app.txt', old_string: 'one\ntwo', new_string: 'one\nTWO' }],
    ['edit_file', { path: 'app.txt', old_string: 'three', new_string: 'THREE' }],
    ['edit_file', { path: 'package.json', old_string: '"private": true,', new_string: '"private": true,\n  "dependencies": { "dep": "file:./dep" },' }],
  );
  respond({ content: 'Done.' });
  respond(pass);
  respond(pass);
  respond({ content: 'Complete.' });
  try {
    await conductor.startDeveloper(id);
    await vi.waitFor(() => expect(store.get(id)?.phase).toBe('done'), { timeout: 30_000, interval: 100 });
    expect(store.messages(id).filter((m) => m.kind === 'approval')).toEqual([]);
    expect(readFileSync(join(worktree, 'app.txt'), 'utf8')).toBe('one\r\nTWO\r\nTHREE\r\n');
    const notes = store.messages(id).flatMap((m) => (m.kind === 'note' ? [m.text] : []));
    expect(notes).toContain('Installed dependencies: npm install.');
    expect(notes).toContain('Checks passed: test.');
    expect(await workspace.changes(worktree)).toEqual([]);
    const committed = execFileSync('git', ['-C', worktree, 'ls-files'], { encoding: 'utf8' }).split('\n');
    expect(committed).toContain('package-lock.json');
    expect(committed.some((file) => file.startsWith('node_modules/'))).toBe(false);
    expect(readFileSync(join(repo, 'package.json'), 'utf8')).toBe(manifest);
  } finally {
    conductor.stopAll();
    rmSync(root, { force: true, recursive: true, maxRetries: 10, retryDelay: 100 });
  }
}, 45_000);
