import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { branchName, NO_HOOKS, setupHints, workspace } from '../../src/main/services/threads/workspace';

beforeAll(() => {
  process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Ark Test';
  process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'ark@test.local';
});

let root: string;
let repo: string;
let wt: string;
let base: string;
let mainBranch: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ark-ws-'));
  repo = join(root, 'repo');
  wt = join(root, 'wt');
  mkdirSync(repo);
  git(repo, 'init', '-q');
  writeFileSync(join(repo, 'README.md'), 'hi');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  base = git(repo, 'rev-parse', 'HEAD');
  mainBranch = git(repo, 'branch', '--show-current');
});
// Retries: on Windows a killed process tree can hold the folder for a moment after taskkill returns.
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 }));

const pkg = (scripts: Record<string, string>) => {
  const d = join(root, 'proj');
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'package.json'), JSON.stringify({ scripts }));
  return d;
};

test('workspace Git operations ignore a repository fsmonitor command', async () => {
  git(repo, 'config', 'core.fsmonitor', 'touch fsmonitor-hit');
  writeFileSync(join(repo, 'README.md'), 'changed');
  expect(await workspace.changes(repo)).toContain('README.md');
  expect(existsSync(join(repo, 'fsmonitor-hit'))).toBe(false);
});

test('head is undefined for a repo with no commit and for a plain folder', async () => {
  const empty = join(root, 'empty');
  mkdirSync(empty);
  git(empty, 'init', '-q');
  expect(await workspace.head(empty)).toBeUndefined();
  expect(await workspace.head(root)).toBeUndefined();
  expect(await workspace.head(repo)).toBe(base);
});

test('addWorktree creates the branch in a new folder and leaves the repo on its own branch', async () => {
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  expect(existsSync(join(wt, 'README.md'))).toBe(true);
  expect(git(repo, 'branch', '--show-current')).toBe(mainBranch);
  expect(git(wt, 'branch', '--show-current')).toBe('ark/demo-1234abcd');
});

test('branch reports the checked-out worktree branch and detects a detached HEAD', async () => {
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  expect(await workspace.branch(wt)).toBe('ark/demo-1234abcd');
  git(wt, 'switch', '--detach');
  expect(await workspace.branch(wt)).toBeUndefined();
});

test('addWorktree throws git stderr when the branch exists', async () => {
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  await expect(workspace.addWorktree(repo, join(root, 'wt2'), 'ark/demo-1234abcd')).rejects.toThrow(/already exists/);
});

test('commitAll commits new and changed files, and returns undefined when clean', async () => {
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  writeFileSync(join(wt, 'new.txt'), 'x');
  const sha = await workspace.commitAll(wt, 'ark: phase 1 - demo');
  expect(sha).toMatch(/^[0-9a-f]{40}$/);
  expect(await workspace.commitAll(wt, 'again')).toBeUndefined();
  expect(await workspace.diff(wt, base)).toContain('+x');
  expect(await workspace.log(wt, base)).toContain('ark: phase 1 - demo');
});

test('commitPlan commits only the plan even when another file is already staged', async () => {
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  writeFileSync(join(wt, 'other.txt'), 'user work');
  git(wt, 'add', 'other.txt');
  writeFileSync(join(wt, 'plan.md'), 'plan');
  await workspace.commitPlan(wt, 'plan.md', 'plan');
  expect(git(wt, 'show', '--format=', '--name-only', 'HEAD')).toBe('plan.md');
  expect(git(wt, 'diff', '--cached', '--name-only')).toBe('other.txt');
});

test('commitPlan commits the plan even when the project ignores docs/', async () => {
  writeFileSync(join(repo, '.gitignore'), 'docs/\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'ignore docs');
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  mkdirSync(join(wt, 'docs', 'plans'), { recursive: true });
  writeFileSync(join(wt, 'docs', 'plans', 'p.md'), 'plan');
  await workspace.commitPlan(wt, 'docs/plans/p.md', 'plan');
  expect(git(wt, 'show', '--format=', '--name-only', 'HEAD')).toBe('docs/plans/p.md');
});

test("Ark's own git runs none of the project's hooks", async () => {
  // A hooks folder in the tree (husky-style): pre-commit fails, post-checkout leaves a mark.
  const hooks = join(repo, '.githooks');
  mkdirSync(hooks);
  writeFileSync(join(hooks, 'pre-commit'), '#!/bin/sh\necho hooked >&2\nexit 1\n');
  writeFileSync(join(hooks, 'post-checkout'), `#!/bin/sh\necho ran > "${join(root, 'post-checkout-ran').replace(/\\/g, '/')}"\n`);
  git(repo, 'config', 'core.hooksPath', '.githooks');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--no-verify', '-m', 'hooks');
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  expect(existsSync(join(root, 'post-checkout-ran'))).toBe(false);
  writeFileSync(join(wt, 'new.txt'), 'x');
  expect(await workspace.commitAll(wt, 'ark: phase 1 - demo')).toMatch(/^[0-9a-f]{40}$/);
  expect(existsSync(NO_HOOKS)).toBe(false);
});

test('isRepoRoot is true only for the top folder of a repository, whatever the path spelling', async () => {
  const sub = join(repo, 'sub');
  mkdirSync(sub);
  expect(await workspace.isRepoRoot(repo)).toBe(true);
  expect(await workspace.isRepoRoot(`${repo.replace(/\\/g, '/')}/`)).toBe(true);
  if (process.platform === 'win32') expect(await workspace.isRepoRoot(repo.toUpperCase())).toBe(true);
  expect(await workspace.isRepoRoot(sub)).toBe(false);
  expect(await workspace.isRepoRoot(root)).toBe(false);
  expect(await workspace.isRepoRoot(join(root, 'missing'))).toBe(false);
  await workspace.addWorktree(repo, wt, 'ark/demo-1234abcd');
  expect(await workspace.isRepoRoot(wt)).toBe(true);
});

test('a check that runs past its time is reported as timed out', async () => {
  const d = pkg({ test: `node -e "setTimeout(() => {}, 2000)"` });
  const [test] = await workspace.runChecks(d, ['test'], 500);
  expect(test).toMatchObject({ script: 'test', ok: false });
  expect(test.tail).toMatch(/^timed out after 0\.5 s\n/);
}, 60_000);

test('projectChecks keeps the known scripts in order', () => {
  const d = pkg({ build: 'b', dev: 'd', test: 't', lint: 'l' });
  expect(workspace.projectChecks(d)).toEqual(['lint', 'test', 'build']);
});

test('checkCommands lists the checks as typed commands', () => {
  const d = pkg({ test: 't', lint: 'l', dev: 'd' });
  mkdirSync(join(d, 'web'));
  writeFileSync(join(d, 'web', 'package.json'), JSON.stringify({ scripts: { lint: 'l' } }));
  writeFileSync(join(d, 'pyproject.toml'), '[project]\nname = "x"\n\n[tool.ruff]\nline-length = 100\n');
  expect(workspace.checkCommands(d)).toEqual(['npm run lint', 'npm run test', 'npm test', 'npm --prefix web run lint', 'ruff check .']);
});

test('projectChecks finds npm checks in subfolders and the Python checks, and setupHints what the worktree lacks', () => {
  const d = pkg({ test: 't' });
  const sub = (name: string, scripts: object) => {
    mkdirSync(join(d, name), { recursive: true });
    writeFileSync(join(d, name, 'package.json'), JSON.stringify({ scripts }));
  };
  sub('web', { lint: 'l', test: 't', dev: 'd' });
  sub('node_modules', { test: 't' });
  sub('.hidden', { test: 't' });
  sub('bad name', { test: 't' });
  sub('docs', { dev: 'd' });
  writeFileSync(join(d, 'pyproject.toml'), '[project]\nname = "x"\n\n[tool.ruff]\nline-length = 100\n\n[tool.pytest.ini_options]\naddopts = "-q"\n');
  expect(workspace.projectChecks(d)).toEqual(['test', 'npm --prefix web run lint', 'npm --prefix web run test', 'ruff check .', 'python -m pytest -q']);
  // The root node_modules exists: it is the excluded subfolder made above.
  expect(setupHints(d)).toEqual([
    'web/node_modules is missing: run npm --prefix web ci first.',
    expect.stringContaining('python -m venv .venv'),
  ]);
  mkdirSync(join(d, 'web', 'node_modules'), { recursive: true });
  mkdirSync(join(d, '.venv', 'Scripts'), { recursive: true });
  writeFileSync(join(d, '.venv', 'Scripts', 'python.exe'), '');
  expect(setupHints(d)).toEqual([]);
  rmSync(join(d, 'node_modules'), { recursive: true });
  expect(setupHints(d)).toEqual(['node_modules is missing: run npm ci first.']);
});

test('runChecks skips a check whose tool is not installed and refuses unknown names', async () => {
  const d = pkg({});
  const path = process.env.PATH;
  process.env.PATH = join(root, 'no-tools');
  try {
    const results = await workspace.runChecks(d, ['ruff check .', 'python -m pytest -q', 'rm -rf .']);
    expect(results).toEqual([
      { script: 'ruff check .', ok: true, tail: '', skipped: true },
      { script: 'python -m pytest -q', ok: true, tail: '', skipped: true },
      { script: 'rm -rf .', ok: false, tail: 'Unknown check' },
    ]);
  } finally {
    process.env.PATH = path;
  }
}, 60_000);

test('installs: npm ci for what the lock file holds, npm install for anything new, nothing when it is not needed', () => {
  const d = join(root, 'installs');
  for (const sub of ['web', 'dep']) mkdirSync(join(d, sub), { recursive: true });
  const json = (file: string, value: object) => writeFileSync(join(d, file), JSON.stringify(value));
  const scripts = { test: 'node x' };
  const ci = { dir: '', command: 'npm ci', adds: [] };
  const install = (...adds: string[]) => ({ dir: '', command: 'npm install', adds });
  json('package.json', { scripts });
  expect(workspace.installs(d)).toEqual([]); // no dependencies
  json('package.json', { scripts, devDependencies: { a: '1' } });
  expect(workspace.installs(d)).toEqual([install('a@1')]); // no lock file
  json('package-lock.json', { packages: { '': { devDependencies: { a: '1' } }, dep: {}, 'node_modules/a': { dependencies: { z: '9' } } } });
  expect(workspace.installs(d)).toEqual([ci]);
  mkdirSync(join(d, 'node_modules'));
  expect(workspace.installs(d)).toEqual([ci]); // interrupted: npm did not get to its own lock file
  json('node_modules/.package-lock.json', {});
  expect(workspace.installs(d)).toEqual([]);
  json('package.json', { scripts, devDependencies: { a: '2', c: '1' } });
  expect(workspace.installs(d)).toEqual([install('a@2', 'c@1')]);
  json('package.json', { scripts });
  expect(workspace.installs(d)).toEqual([]);
  json('package.json', { workspaces: ['dep'], devDependencies: { a: '1' } });
  expect(workspace.installs(d)).toEqual([]);
  json('dep/package.json', { dependencies: { new: '3' } }); // the project's own package asks for more
  expect(workspace.installs(d)).toEqual([install('new@3')]);
  rmSync(join(d, 'dep/package.json'));
  json('package.json', { scripts, devDependencies: { a: '1' } });
  json('web/package.json', { scripts, dependencies: { b: '1' } });
  expect(workspace.installs(d)).toEqual([{ dir: 'web', command: 'npm --prefix web install', adds: ['b@1'] }]);
  writeFileSync(join(d, 'web/pnpm-lock.yaml'), '');
  expect(workspace.installs(d)).toEqual([{ dir: 'web', adds: [] }]); // not npm's project
  mkdirSync(join(d, 'web/node_modules'));
  expect(workspace.installs(d)).toEqual([]);
});

test('ignored follows each folder, and diff puts the lock files last', async () => {
  await workspace.addWorktree(repo, wt, 'ark/x-12345678');
  writeFileSync(join(wt, '.gitignore'), '/node_modules/\n');
  expect(await workspace.ignored(wt, 'node_modules/x')).toBe(true);
  expect(await workspace.ignored(wt, 'web/node_modules/x')).toBe(false);
  mkdirSync(join(wt, 'web'));
  for (const file of ['package-lock.json', 'web/package-lock.json', 'package.json', 'web/z.ts']) writeFileSync(join(wt, file), 'x\n');
  await workspace.commitAll(wt, 'files');
  const files = [...(await workspace.diff(wt, base)).matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]);
  expect(files).toEqual(['.gitignore', 'package.json', 'web/z.ts', 'package-lock.json', 'web/package-lock.json']);
});

test('projectChecks is empty without package.json or with broken JSON', () => {
  expect(workspace.projectChecks(root)).toEqual([]);
  const d = join(root, 'bad');
  mkdirSync(d);
  writeFileSync(join(d, 'package.json'), '{nope');
  expect(workspace.projectChecks(d)).toEqual([]);
});

test('runChecks runs every script and keeps the tail of a failure', async () => {
  const d = pkg({
    lint: `node -e "console.log('fine')"`,
    test: `node -e "console.error('boom'); process.exit(1)"`,
  });
  const r = await workspace.runChecks(d, ['lint', 'test']);
  expect(r.map((x) => [x.script, x.ok])).toEqual([['lint', true], ['test', false]]);
  expect(r[1].tail).toContain('boom');
  expect(r[1].tail).not.toContain('timed out');
  expect(r[0].tail).toBe('');
}, 60_000);

test('a check killed for too much output says so, not "timed out"', async () => {
  const d = pkg({ test: `node -e "process.stdout.write('x'.repeat(70 * 1024 * 1024))"` });
  const [r] = await workspace.runChecks(d, ['test']);
  expect(r.ok).toBe(false);
  expect(r.tail).toContain('output over 64 MB');
  expect(r.tail).not.toContain('timed out');
}, 60_000);

test('a check killed by its timeout says "timed out"', async () => {
  const d = pkg({ test: `node -e "setTimeout(() => {}, 30000)"` });
  const [r] = await workspace.runChecks(d, ['test'], 300);
  expect(r.tail).toContain('timed out after');
}, 60_000);

test('runChecks stops the running check on abort and skips the rest', async () => {
  const d = pkg({ test: `node -e "setTimeout(()=>{},60000)"`, lint: `node -e ""` });
  const ac = new AbortController();
  const p = workspace.runChecks(d, ['test', 'lint'], 60_000, ac.signal);
  setTimeout(() => ac.abort(), 300);
  const r = await p;
  expect(r).toHaveLength(1);
  expect(r[0]).toMatchObject({ script: 'test', ok: false });
  expect(r[0].tail.startsWith('stopped')).toBe(true);
}, 30_000);

test('branchName slugs the title and keeps the id prefix', () => {
  expect(branchName('Add login page!', '1234abcd-0000-0000-0000-000000000000')).toBe('ark/add-login-page-1234abcd');
  expect(branchName('x'.repeat(39) + ' yyy', '1234abcd-0')).toBe(`ark/${'x'.repeat(39)}-1234abcd`);
});

test('changes lists uncommitted paths, tracked and untracked, with plain slashes', async () => {
  expect(await workspace.changes(repo)).toEqual([]);
  writeFileSync(join(repo, 'README.md'), 'changed');
  mkdirSync(join(repo, 'docs', 'plans'), { recursive: true });
  writeFileSync(join(repo, 'docs', 'plans', 'a plan.md'), 'x');
  expect((await workspace.changes(repo)).sort()).toEqual(['README.md', 'docs/plans/a plan.md']);
});
