import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import {
  branches,
  commit,
  createBranch,
  deleteBranch,
  discard,
  fetch,
  mergeAbort,
  mergeBranch,
  pruneWorktrees,
  pull,
  push,
  removeWorktree,
  show,
  stage,
  status,
  switchBranch,
  commitThread,
  mergeThread,
  pushThread,
  threadBranch,
  threadGit,
  unstage,
  worktrees,
} from '../../src/main/services/git/repo';
import { gitNow, queued } from '../../src/main/services/git/run';
import * as wts from '../../src/main/services/git/worktrees';
import type { WorktreeDeps } from '../../src/main/services/git/worktrees';
import { groups } from '../../src/shared/git';
import type { Thread } from '../../src/shared/thread';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Plain git for test setup: unlike the code under test it runs hooks and reads the global config. */
const sh = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const put = (dir: string, rel: string, data: string | Uint8Array) => writeFileSync(join(dir, rel), data);

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ark-git-'));
  dirs.push(dir);
  sh(dir, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) sh(dir, 'config', k, v);
  return dir;
}

/** A repo with one commit holding the given files. */
function committed(files: Record<string, string>): string {
  const dir = repo();
  for (const [rel, text] of Object.entries(files)) put(dir, rel, text);
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

const rows = async (dir: string) => (await status(dir)).entries.map((e) => `${e.x}${e.y} ${e.rel}`);

test('status ignores a repository fsmonitor command', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  sh(dir, 'config', 'core.fsmonitor', 'touch fsmonitor-hit');
  put(dir, 'a.txt', 'changed\n');
  expect(await rows(dir)).toContain('.M a.txt');
  expect(existsSync(join(dir, 'fsmonitor-hit'))).toBe(false);
});

test('status lists modified, staged, untracked and the branch', async () => {
  const dir = committed({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  put(dir, 'a.txt', 'a2\n');
  put(dir, 'b.txt', 'b2\n');
  sh(dir, 'add', 'b.txt');
  put(dir, 'c.txt', 'c\n');
  const s = await status(dir);
  expect(s).toMatchObject({ branch: 'main', merging: false, truncated: false, ahead: 0, behind: 0 });
  expect(s.oid).toMatch(/^[0-9a-f]{40,64}$/);
  expect(s.entries).toEqual([
    { rel: 'a.txt', x: '.', y: 'M', conflict: false },
    { rel: 'b.txt', x: 'M', y: '.', conflict: false },
    { rel: 'c.txt', x: '?', y: '?', conflict: false },
  ]);
});

test('stage and unstage single files and all', async () => {
  const dir = committed({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  put(dir, 'a.txt', 'a2\n');
  put(dir, 'b.txt', 'b2\n');
  put(dir, 'c.txt', 'c\n');
  await stage(dir, ['a.txt']);
  expect(await rows(dir)).toEqual(['M. a.txt', '.M b.txt', '?? c.txt']);
  await unstage(dir, ['a.txt']);
  expect(await rows(dir)).toEqual(['.M a.txt', '.M b.txt', '?? c.txt']);
  await stage(dir, []);
  expect(await rows(dir)).toEqual(['M. a.txt', 'M. b.txt', 'A. c.txt']);
  await unstage(dir, []);
  expect(await rows(dir)).toEqual(['.M a.txt', '.M b.txt', '?? c.txt']);
  // staging a deletion works too
  rmSync(join(dir, 'a.txt'));
  await stage(dir, ['a.txt']);
  expect(await rows(dir)).toContain('D. a.txt');
});

test('unstage works before the first commit', async () => {
  const dir = repo();
  put(dir, 'a.txt', 'a\n');
  put(dir, 'b.txt', 'b\n');
  await stage(dir, ['a.txt']);
  expect(await rows(dir)).toEqual(['A. a.txt', '?? b.txt']);
  await unstage(dir, ['a.txt']);
  expect(await rows(dir)).toEqual(['?? a.txt', '?? b.txt']);
  await stage(dir, []);
  await unstage(dir, []);
  expect(await rows(dir)).toEqual(['?? a.txt', '?? b.txt']);
});

test('unstaging a rename unstages both paths', async () => {
  const dir = committed({ 'a.txt': 'some content that git can match as a rename\n' });
  sh(dir, 'mv', 'a.txt', 'b.txt');
  expect((await status(dir)).entries).toMatchObject([{ rel: 'b.txt', x: 'R', orig: 'a.txt' }]);
  await unstage(dir, ['b.txt']);
  const entries = (await status(dir)).entries;
  expect(entries.filter((e) => e.x !== '.' && e.x !== '?')).toEqual([]);
  expect(await rows(dir)).toEqual(['.D a.txt', '?? b.txt']);
});

test('discard restores a tracked file and trashes an untracked one', async () => {
  const dir = committed({ 'a.txt': 'one\n', 's.txt': 's\n' });
  put(dir, 'a.txt', 'two\n');
  put(dir, 's.txt', 's2\n');
  sh(dir, 'add', 's.txt'); // staged only: not in the Changes group, so discard must leave it alone
  put(dir, 'u.txt', 'new\n');
  const trash = vi.fn(async (abs: string) => rmSync(abs));
  await discard(dir, ['s.txt', 'a.txt', 'u.txt', 'nope.txt'], trash);
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\n');
  expect(trash).toHaveBeenCalledTimes(1);
  expect(trash).toHaveBeenCalledWith(join(dir, 'u.txt'));
  expect(await rows(dir)).toEqual(['M. s.txt']);
});

test('discard with no list takes every entry in Changes', async () => {
  const dir = committed({ 'a.txt': 'one\n', 'b.txt': 'one\n' });
  put(dir, 'a.txt', 'two\n');
  rmSync(join(dir, 'b.txt'));
  put(dir, 'u.txt', 'new\n');
  const trash = vi.fn(async (abs: string) => rmSync(abs));
  await discard(dir, [], trash);
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\n');
  expect(readFileSync(join(dir, 'b.txt'), 'utf8')).toBe('one\n');
  expect(trash).toHaveBeenCalledWith(join(dir, 'u.txt'));
  expect(await rows(dir)).toEqual([]);
});

test('odd names stage, unstage and discard as plain names', async () => {
  // ':(top)x.txt' cannot exist on Windows; '[ab].txt' is glob magic that would also match a.txt
  const odd = ['-rf.txt', 'a b ü.txt', '[ab].txt', ...(process.platform === 'win32' ? [] : [':(top)x.txt'])];
  const dir = committed({ 'a.txt': 'a\n' });
  put(dir, 'a.txt', 'a2\n'); // a decoy a glob would catch
  for (const n of odd) put(dir, n, 'x\n');
  await stage(dir, odd);
  expect(await rows(dir)).toEqual(expect.arrayContaining(odd.map((n) => `A. ${n}`)));
  expect(await rows(dir)).toContain('.M a.txt');
  await unstage(dir, odd);
  expect(await rows(dir)).toEqual(expect.arrayContaining(odd.map((n) => `?? ${n}`)));
  const trash = vi.fn(async (abs: string) => rmSync(abs));
  await discard(dir, odd, trash);
  expect(trash.mock.calls.map((c) => c[0]).sort()).toEqual(odd.map((n) => join(dir, n)).sort());
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('a2\n'); // the decoy is untouched

  // tracked odd names are discarded by restore, not trashed
  for (const n of odd) put(dir, n, 'x\n');
  sh(dir, 'add', '--', ...odd);
  sh(dir, 'commit', '-q', '-m', 'odd');
  for (const n of odd) put(dir, n, 'changed\n');
  trash.mockClear();
  await discard(dir, odd, trash);
  expect(trash).not.toHaveBeenCalled();
  for (const n of odd) expect(readFileSync(join(dir, n), 'utf8')).toBe('x\n');
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('a2\n');
});

test('commit commits staged only; all stages everything first', async () => {
  const dir = committed({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  put(dir, 'a.txt', 'a2\n');
  put(dir, 'b.txt', 'b2\n');
  await stage(dir, ['a.txt']);
  await commit(dir, 'only a\n\nwith a body', false);
  expect(sh(dir, 'log', '-1', '--format=%B').trim()).toBe('only a\n\nwith a body');
  expect(sh(dir, 'show', '--name-only', '--format=', 'HEAD').trim()).toBe('a.txt');
  expect(await rows(dir)).toEqual(['.M b.txt']);
  put(dir, 'c.txt', 'c\n');
  await commit(dir, 'everything', true);
  expect(sh(dir, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort()).toEqual(['b.txt', 'c.txt']);
  expect(await rows(dir)).toEqual([]);
});

test('commit refuses an empty message', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  put(dir, 'a.txt', 'a2\n');
  await stage(dir, []);
  await expect(commit(dir, ' \n\t', false)).rejects.toThrow('Write a commit message');
  await expect(commit(dir, '', true)).rejects.toThrow('Write a commit message');
  expect(await rows(dir)).toEqual(['M. a.txt']);
  expect(sh(dir, 'rev-list', '--count', 'HEAD').trim()).toBe('1');
});

test('a pre-commit hook never runs', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  put(dir, '.git/hooks/pre-commit', '#!/bin/sh\necho ran > hook-ran\n');
  // control: plain git does run this hook here, so the assertion below can fail
  sh(dir, 'commit', '-q', '--allow-empty', '-m', 'control');
  expect(existsSync(join(dir, 'hook-ran'))).toBe(true);
  rmSync(join(dir, 'hook-ran'));
  put(dir, 'a.txt', 'a2\n');
  await stage(dir, ['a.txt']);
  await commit(dir, 'no hooks', false);
  expect(existsSync(join(dir, 'hook-ran'))).toBe(false);
  expect(sh(dir, 'log', '-1', '--format=%s').trim()).toBe('no hooks');
});

test('show reads HEAD and index, reports missing, binary and large', async () => {
  const dir = repo();
  put(dir, 'new.txt', 'x\n');
  expect(await show(dir, 'new.txt', 'head')).toEqual({ kind: 'missing' }); // no commit yet
  expect(await show(dir, 'nope.txt', 'index')).toEqual({ kind: 'missing' });
  put(dir, 'a.txt', 'héllo\n');
  put(dir, 'bin.dat', Buffer.from([1, 2, 0, 3]));
  put(dir, 'big.txt', Buffer.alloc(5 * 1024 * 1024 + 1, 'a'));
  put(dir, 'edge.txt', Buffer.alloc(5 * 1024 * 1024, 'a'));
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'init');
  put(dir, 'a.txt', 'staged\n');
  sh(dir, 'add', 'a.txt');
  put(dir, 'a.txt', 'worktree\n');
  expect(await show(dir, 'a.txt', 'head')).toEqual({ kind: 'text', text: 'héllo\n' });
  expect(await show(dir, 'a.txt', 'index')).toEqual({ kind: 'text', text: 'staged\n' });
  expect(await show(dir, 'bin.dat', 'head')).toEqual({ kind: 'binary' });
  expect(await show(dir, 'big.txt', 'head')).toEqual({ kind: 'large', size: 5 * 1024 * 1024 + 1 });
  expect((await show(dir, 'edge.txt', 'index')).kind).toBe('text'); // exactly 5 MB is still shown
  expect(await show(dir, 'nope.txt', 'head')).toEqual({ kind: 'missing' });
  sh(dir, 'rm', '-q', '-f', '--cached', 'a.txt');
  expect(await show(dir, 'a.txt', 'index')).toEqual({ kind: 'missing' });
  expect(await show(dir, 'a.txt', 'head')).toEqual({ kind: 'text', text: 'héllo\n' });
});

test('a merge conflict shows as conflict and merging; empty message commits with Git\'s message after staging; mergeAbort clears it', async () => {
  const dir = committed({ 'a.txt': 'base\n' });
  sh(dir, 'checkout', '-q', '-b', 'other');
  put(dir, 'a.txt', 'other\n');
  sh(dir, 'commit', '-q', '-am', 'other change');
  sh(dir, 'checkout', '-q', 'main');
  put(dir, 'a.txt', 'main\n');
  sh(dir, 'commit', '-q', '-am', 'main change');

  expect(() => sh(dir, 'merge', 'other')).toThrow();
  const s = await status(dir);
  expect(s.merging).toBe(true);
  expect(s.mergeHead).toBe('other');
  expect(s.entries).toMatchObject([{ rel: 'a.txt', conflict: true }]);
  expect(groups(s.entries).conflicts).toHaveLength(1);
  await expect(commit(dir, '', false)).rejects.toThrow(); // still unresolved: Git refuses

  put(dir, 'a.txt', 'fixed\n');
  await stage(dir, ['a.txt']);
  await commit(dir, '  ', false); // empty message while merging: --no-edit
  expect(sh(dir, 'log', '-1', '--format=%s').trim()).toBe("Merge branch 'other'");
  expect((await status(dir)).merging).toBe(false);

  sh(dir, 'reset', '-q', '--hard', 'HEAD^');
  expect(() => sh(dir, 'merge', 'other')).toThrow();
  expect((await status(dir)).merging).toBe(true);
  await mergeAbort(dir);
  const after = await status(dir);
  expect(after.merging).toBe(false);
  expect(after.entries).toEqual([]);
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('main\n');
});

test('a status started during a commit waits for it', async () => {
  const dir = committed({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  put(dir, 'a.txt', 'a2\n');
  await stage(dir, ['a.txt']);
  const [, s] = await Promise.all([commit(dir, 'wait for me', false), status(dir)]);
  expect(s.entries).toEqual([]);

  // also when the commit has more steps before it commits (add -A first)
  put(dir, 'b.txt', 'b2\n');
  const [, s2] = await Promise.all([commit(dir, 'again', true), status(dir)]);
  expect(s2.entries).toEqual([]);
});

test('a failed call does not block the next one on the same folder', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const bad = commit(dir, '', false);
  const good = status(dir);
  await expect(bad).rejects.toThrow('Write a commit message');
  expect((await good).branch).toBe('main');
});

test('unstage works before the first commit when the file was edited after staging', async () => {
  const dir = repo();
  put(dir, 'a.txt', 'a\n');
  await stage(dir, ['a.txt']);
  put(dir, 'a.txt', 'edited after staging\n'); // AM: git rm --cached refuses this without -f
  expect(await rows(dir)).toEqual(['AM a.txt']);
  await unstage(dir, ['a.txt']);
  expect(await rows(dir)).toEqual(['?? a.txt']);
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('edited after staging\n'); // the worktree is never touched
  await stage(dir, []);
  put(dir, 'a.txt', 'edited again\n');
  await unstage(dir, []);
  expect(await rows(dir)).toEqual(['?? a.txt']);
});

test('every operation refuses a folder that is not the repository root', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  mkdirSync(join(dir, 'app'));
  put(dir, 'app/x.txt', 'x\n');
  const app = join(dir, 'app');
  const msg = "Open the repository's root folder to use Git";
  const trash = vi.fn(async () => {});
  await expect(status(app)).rejects.toThrow(msg);
  await expect(show(app, 'x.txt', 'head')).rejects.toThrow(msg);
  await expect(stage(app, ['x.txt'])).rejects.toThrow(msg);
  await expect(unstage(app, [])).rejects.toThrow(msg);
  await expect(discard(app, [], trash)).rejects.toThrow(msg);
  await expect(commit(app, 'm', true)).rejects.toThrow(msg);
  await expect(mergeAbort(app)).rejects.toThrow(msg);
  expect(trash).not.toHaveBeenCalled();
  expect(await rows(dir)).toEqual(['?? app/x.txt']); // nothing happened
  expect(sh(dir, 'rev-list', '--count', 'HEAD').trim()).toBe('1');
});

test('a worktree, whose .git is a file, counts as a root', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = mkdtempSync(join(tmpdir(), 'ark-git-wt-'));
  dirs.push(wt);
  sh(dir, 'worktree', 'add', '-q', '-b', 'side', wt);
  expect(readFileSync(join(wt, '.git'), 'utf8').startsWith('gitdir:')).toBe(true);
  put(wt, 'a.txt', 'a2\n');
  expect((await status(wt)).branch).toBe('side');
  await stage(wt, []);
  await commit(wt, 'in the worktree', false);
  expect(sh(wt, 'log', '-1', '--format=%s').trim()).toBe('in the worktree');
});

test('status takes no optional lock: it never rewrites the index', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const index = () => readFileSync(join(dir, '.git', 'index'));
  const t = new Date(Date.now() + 60_000);
  utimesSync(join(dir, 'a.txt'), t, t); // same content, new stat data: a plain git status refreshes the index
  const before = index();
  expect((await status(dir)).entries).toEqual([]);
  expect(index().equals(before)).toBe(true);
  sh(dir, 'status'); // control: plain git does rewrite it here, so the assertion above can fail
  expect(index().equals(before)).toBe(false);
});

test('commit with nothing staged says so', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  await expect(commit(dir, 'm', false)).rejects.toThrow(/nothing/);
});

test('commit all refuses while conflicts are unresolved', async () => {
  const dir = committed({ 'a.txt': 'base\n' });
  sh(dir, 'checkout', '-q', '-b', 'other');
  put(dir, 'a.txt', 'other\n');
  sh(dir, 'commit', '-q', '-am', 'other change');
  sh(dir, 'checkout', '-q', 'main');
  put(dir, 'a.txt', 'main\n');
  sh(dir, 'commit', '-q', '-am', 'main change');
  expect(() => sh(dir, 'merge', 'other')).toThrow();
  const head = sh(dir, 'rev-parse', 'HEAD');
  await expect(commit(dir, 'with markers', true)).rejects.toThrow('Resolve the conflicts first');
  await expect(commit(dir, '', true)).rejects.toThrow('Resolve the conflicts first');
  expect(sh(dir, 'rev-parse', 'HEAD')).toBe(head);
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toContain('<<<<<<<'); // add -A did not run
  expect(await rows(dir)).toEqual(['UU a.txt']);
});

/** A merge of `other` into main with a conflict in a.txt; `other` also adds n.txt, which the merge stages by itself. */
function conflicted(): string {
  const dir = committed({ 'a.txt': 'base\n' });
  sh(dir, 'checkout', '-q', '-b', 'other');
  put(dir, 'a.txt', 'other\n');
  put(dir, 'n.txt', 'new\n');
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', 'other change');
  sh(dir, 'checkout', '-q', 'main');
  put(dir, 'a.txt', 'main\n');
  sh(dir, 'commit', '-q', '-am', 'main change');
  expect(() => sh(dir, 'merge', 'other')).toThrow();
  return dir;
}

test('unstage never touches a conflicted path, not even for "all"', async () => {
  const dir = conflicted();
  const sorted = async (d: string) => (await status(d)).entries.map((e) => `${e.x}${e.y} ${e.rel}`).sort(); // git lists unmerged paths last
  expect(await sorted(dir)).toEqual(['A. n.txt', 'UU a.txt']);
  await unstage(dir, ['a.txt']); // asked by name
  expect(await sorted(dir)).toEqual(['A. n.txt', 'UU a.txt']);
  await unstage(dir, []);
  expect(await sorted(dir)).toEqual(['?? n.txt', 'UU a.txt']); // the conflict is still open
  expect(sh(dir, 'ls-files', '-u')).toContain('a.txt');
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toContain('<<<<<<<');
  await unstage(dir, []); // nothing staged any more: a no-op, not an error
  expect(await sorted(dir)).toEqual(['?? n.txt', 'UU a.txt']);
});

test('the merge banner has no name when no branch reaches the merged commit', async () => {
  const dir = committed({ 'a.txt': 'base\n' });
  sh(dir, 'checkout', '-q', '-b', 'other');
  put(dir, 'a.txt', 'other\n');
  sh(dir, 'commit', '-q', '-am', 'other change');
  const sha = sh(dir, 'rev-parse', 'HEAD').trim();
  sh(dir, 'checkout', '-q', 'main');
  put(dir, 'a.txt', 'main\n');
  sh(dir, 'commit', '-q', '-am', 'main change');
  sh(dir, 'branch', '-q', '-D', 'other'); // the commit stays, but no ref names it
  expect(() => sh(dir, 'merge', sha)).toThrow();
  const s = await status(dir);
  expect(s.merging).toBe(true);
  expect(s.mergeHead).toBeUndefined(); // not the string "undefined"
});

test('a failure that only talks on stdout gets a capped message', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  put(dir, 'a.txt', 'x'.repeat(20_000) + '\n');
  // `diff --exit-code` prints the whole diff on stdout and exits 1
  const err = await gitNow(dir, ['diff', '--exit-code']).catch((e: Error) => e);
  expect(err).toBeInstanceOf(Error);
  expect((err as Error).message.length).toBe(2000);
});

test('the queue key ignores case and how the path is spelled', async () => {
  const base = mkdtempSync(join(tmpdir(), 'ark-q-'));
  dirs.push(base);
  const order: string[] = [];
  const slow = queued(join(base, 'Repo'), async () => {
    await new Promise((r) => setTimeout(r, 60));
    order.push('first');
  });
  const other = queued(join(base, 'repo') + sep + '.' + sep, async () => void order.push('second'));
  await Promise.all([slow, other]);
  expect(order).toEqual(['first', 'second']);
});

/** A `committed()` repo whose `origin` is a local bare repo that already holds `main`: push and pull never touch the network. */
function withOrigin(): { dir: string; bare: string } {
  const dir = committed({ 'a.txt': 'a\n' });
  const bare = mkdtempSync(join(tmpdir(), 'ark-git-bare-'));
  dirs.push(bare);
  sh(bare, 'init', '-q', '--bare', '-b', 'main');
  sh(dir, 'remote', 'add', 'origin', bare);
  sh(dir, 'push', '-q', '-u', 'origin', 'main');
  return { dir, bare };
}

/** A second working copy of the bare repo: where "someone else" makes commits. */
function cloneOf(bare: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'ark-git-clone-'));
  dirs.push(dir);
  sh(dir, 'clone', '-q', '-b', 'main', bare, '.');
  for (const [k, v] of [['user.name', 'Other'], ['user.email', 'o@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) sh(dir, 'config', k, v);
  return dir;
}

/** Commits `rel` in `dir` and returns the new commit's id. */
function commitFile(dir: string, rel: string, text: string): string {
  put(dir, rel, text);
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', `change ${rel}`);
  return sh(dir, 'rev-parse', 'HEAD').trim();
}

test('branches lists local with track counts and remote-only branches', async () => {
  const { dir, bare } = withOrigin();
  const other = cloneOf(bare);
  sh(other, 'switch', '-q', '-c', 'feat');
  commitFile(other, 'f.txt', 'f\n');
  sh(other, 'push', '-q', 'origin', 'feat');
  commitFile(dir, 'a.txt', 'a2\n'); // one commit ahead of origin/main
  sh(dir, 'branch', 'side');
  await fetch(dir);
  const b = await branches(dir);
  expect(b.remote).toEqual(['origin/feat']); // origin/main has a local twin
  expect(b.local[0]).toEqual({ name: 'main', current: true, upstream: 'origin/main', ahead: 1, behind: 0, worktree: dir.replace(/\\/g, '/') });
  expect(b.local[1]).toEqual({ name: 'side', current: false, ahead: 0, behind: 0 });
});

test('branches in another worktree cannot be switched to or deleted, even with force', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  sh(dir, 'branch', 'free');
  const wt = addWorktree(dir, 'in-use');
  const list = await branches(dir);
  expect(list.local.find((b) => b.name === 'in-use')).toEqual({
    name: 'in-use', current: false, ahead: 0, behind: 0, worktree: wt.replace(/\\/g, '/'),
  });
  await expect(switchBranch(dir, 'in-use', false)).rejects.toThrow('Branch is in use at ');
  for (const force of [false, true]) await expect(deleteBranch(dir, 'in-use', force)).rejects.toThrow('Branch is in use at ');
  expect((await status(dir)).branch).toBe('main');
  expect((await status(wt)).branch).toBe('in-use');
  await switchBranch(wt, 'in-use', false); // the branch already current here is still usable
  await switchBranch(dir, 'free', false);
  expect((await status(dir)).branch).toBe('free');
  expect((await branches(wt)).local.find((b) => b.name === 'free')?.worktree).toBe(dir.replace(/\\/g, '/'));
});

test('createBranch switches to the new branch and refuses bad names', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  await createBranch(dir, 'x/y');
  expect((await status(dir)).branch).toBe('x/y');
  for (const bad of ['-x', 'a..b', 'a b', '@{-1}', '']) await expect(createBranch(dir, bad)).rejects.toThrow('Invalid branch name');
  expect((await status(dir)).branch).toBe('x/y');
});

test('switchBranch refuses names not in the list', async () => {
  const { dir, bare } = withOrigin();
  const other = cloneOf(bare);
  sh(other, 'switch', '-q', '-c', 'feat');
  commitFile(other, 'f.txt', 'f\n');
  sh(other, 'push', '-q', 'origin', 'feat');
  sh(dir, 'branch', 'side');
  await fetch(dir);
  await expect(switchBranch(dir, 'nope', false)).rejects.toThrow('Unknown branch');
  await expect(switchBranch(dir, 'origin/feat', false)).rejects.toThrow('Unknown branch'); // a remote name, but track is off
  await expect(switchBranch(dir, 'side', true)).rejects.toThrow('Unknown branch'); // a local name, but track is on
  expect((await status(dir)).branch).toBe('main');
  await switchBranch(dir, 'side', false);
  expect((await status(dir)).branch).toBe('side');
  await switchBranch(dir, 'origin/feat', true);
  expect((await status(dir)).branch).toBe('feat');
  expect(sh(dir, 'rev-parse', '--abbrev-ref', 'feat@{upstream}').trim()).toBe('origin/feat');
});

test('deleteBranch reports unmerged and keeps the branch until forced', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  sh(dir, 'switch', '-q', '-c', 'u');
  commitFile(dir, 'u.txt', 'u\n');
  sh(dir, 'switch', '-q', 'main');
  const names = async () => (await branches(dir)).local.map((b) => b.name);
  expect(await deleteBranch(dir, 'u', false)).toBe('unmerged');
  expect(await names()).toContain('u');
  expect(await deleteBranch(dir, 'u', true)).toBe('deleted');
  expect(await names()).not.toContain('u');
  await expect(deleteBranch(dir, 'main', true)).rejects.toThrow('Unknown branch'); // the current one
  await expect(deleteBranch(dir, 'nope', false)).rejects.toThrow('Unknown branch');
  sh(dir, 'branch', 'merged');
  expect(await deleteBranch(dir, 'merged', false)).toBe('deleted');
});

test('push sets an upstream on first push and pull fast-forwards', async () => {
  const { dir, bare } = withOrigin();
  sh(dir, 'switch', '-q', '-c', 'topic');
  commitFile(dir, 't.txt', 't\n');
  expect((await status(dir)).upstream).toBeUndefined();
  await push(dir);
  expect((await status(dir)).upstream).toBe('origin/topic');
  commitFile(dir, 't.txt', 't2\n');
  await push(dir); // plain push now that there is an upstream
  expect(sh(bare, 'rev-parse', 'topic').trim()).toBe(sh(dir, 'rev-parse', 'HEAD').trim());

  const other = cloneOf(bare);
  sh(other, 'switch', '-q', 'topic');
  const theirs = commitFile(other, 'o.txt', 'o\n');
  sh(other, 'push', '-q', 'origin', 'topic');
  await pull(dir);
  expect(sh(dir, 'rev-parse', 'HEAD').trim()).toBe(theirs);
  expect(readFileSync(join(dir, 'o.txt'), 'utf8')).toBe('o\n');
});

test('pull refuses diverged branches with a readable message', async () => {
  const { dir, bare } = withOrigin();
  const other = cloneOf(bare);
  commitFile(other, 'o.txt', 'o\n');
  sh(other, 'push', '-q', 'origin', 'main');
  const mine = commitFile(dir, 'm.txt', 'm\n');
  await expect(pull(dir)).rejects.toThrow('The branches have diverged. Pull from the terminal to merge or rebase.');
  expect(sh(dir, 'rev-parse', 'HEAD').trim()).toBe(mine);
  expect((await status(dir)).merging).toBe(false);
});

test('push without origin names the missing remote', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  await expect(push(dir)).rejects.toThrow('No remote named origin. Add one from the terminal to push.');
  sh(dir, 'checkout', '-q', '--detach');
  await expect(push(dir)).rejects.toThrow('Check out a branch in the project first');
});

test('a branch named like an option switches and pushes as a plain name', async () => {
  const { dir } = withOrigin();
  sh(dir, 'update-ref', 'refs/heads/-x', 'HEAD'); // `git branch` refuses the name; update-ref and a clone do not
  expect((await branches(dir)).local.map((b) => b.name)).toContain('-x');
  await switchBranch(dir, '-x', false);
  expect((await status(dir)).branch).toBe('-x');
  await push(dir); // no upstream yet
  expect((await status(dir)).upstream).toBe('origin/-x');
});

test('git runs with LC_ALL=C whatever the user has set', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  vi.stubEnv('LC_ALL', 'it_IT.UTF-8');
  try {
    expect((await gitNow(dir, ['-c', 'alias.lc=!echo $LC_ALL', 'lc'])).trim()).toBe('C');
  } finally {
    vi.unstubAllEnvs();
  }
});

test('unstage all unstages every staged file', async () => {
  const dir = committed({ 'a.txt': 'a\n', 'b.txt': 'b\n' });
  put(dir, 'a.txt', 'a2\n');
  put(dir, 'b.txt', 'b2\n');
  await stage(dir, []);
  expect(await rows(dir)).toEqual(['M. a.txt', 'M. b.txt']);
  await unstage(dir, []);
  expect(await rows(dir)).toEqual(['.M a.txt', '.M b.txt']);
});

/** A worktree of `dir` on a new branch `name`, in its own temp folder; returns its path. */
function addWorktree(dir: string, name: string): string {
  const parent = mkdtempSync(join(tmpdir(), 'ark-git-wtp-'));
  dirs.push(parent);
  const wt = join(parent, name);
  sh(dir, 'worktree', 'add', '-q', '-b', name, wt);
  return wt;
}

test('worktrees lists the main one first and removeWorktree removes a clean one', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  const list = await worktrees(dir);
  expect(list).toHaveLength(2);
  expect(list[0]).toMatchObject({ branch: 'main', detached: false });
  expect(list[1]).toMatchObject({ branch: 'wt', locked: false, prunable: false });
  await removeWorktree(dir, wt.replace(/\//g, sep)); // backslashes on Windows: git lists the path with forward slashes
  expect(await worktrees(dir)).toHaveLength(1);
  expect(existsSync(wt)).toBe(false);
  expect((await branches(dir)).local.map((b) => b.name)).toContain('wt');
});

test('removeWorktree refuses the main worktree and unknown paths', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  for (const from of [dir, wt]) {
    await expect(removeWorktree(from, dir)).rejects.toThrow("The main worktree can't be removed");
    await expect(removeWorktree(from, join(dir, 'app'))).rejects.toThrow('Unknown worktree');
  }
  expect(await worktrees(dir)).toHaveLength(2);
  expect(existsSync(wt)).toBe(true);
});

test('removeWorktree refuses a worktree with changes', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  put(wt, 'new.txt', 'x\n');
  await expect(removeWorktree(dir, wt)).rejects.toThrow();
  expect(existsSync(join(wt, 'new.txt'))).toBe(true);
  expect(await worktrees(dir)).toHaveLength(2);
});

test('pruneWorktrees forgets a worktree whose folder is gone', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  rmSync(wt, { recursive: true, force: true });
  expect((await worktrees(dir))[1].prunable).toBe(true);
  await pruneWorktrees(dir);
  expect(await worktrees(dir)).toHaveLength(1);
});

/** A branch `name` off HEAD with one commit per file; HEAD is back on main. */
function branchWith(dir: string, name: string, files: Record<string, string>): void {
  sh(dir, 'switch', '-q', '-c', name);
  for (const [rel, text] of Object.entries(files)) commitFile(dir, rel, text);
  sh(dir, 'switch', '-q', 'main');
}

test('mergeBranch merges with a merge commit', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  branchWith(dir, 'feat', { 'f.txt': 'f\n' });
  expect(await mergeBranch(dir, 'feat')).toBe('merged'); // a fast-forward was possible: --no-ff still makes a commit
  expect(sh(dir, 'rev-list', '--parents', '-1', 'HEAD').trim().split(' ')).toHaveLength(3); // the commit and its two parents
  expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe('f\n');
  expect(sh(dir, 'log', '-1', '--format=%s').trim()).toBe("Merge branch 'feat' into main");
});

test('mergeBranch leaves a conflicting merge in progress', async () => {
  const dir = committed({ 'a.txt': 'base\n' });
  branchWith(dir, 'other', { 'a.txt': 'other\n' });
  commitFile(dir, 'a.txt', 'main\n');
  expect(await mergeBranch(dir, 'other')).toBe('conflict');
  const s = await status(dir);
  expect(s.merging).toBe(true);
  expect(s.entries).toMatchObject([{ rel: 'a.txt', conflict: true }]);
});

test('mergeBranch refuses unknown branches and a detached HEAD, and rethrows failures that are not conflicts', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  branchWith(dir, 'feat', { 'f.txt': 'f\n' });
  await expect(mergeBranch(dir, 'nope')).rejects.toThrow('Unknown branch');
  put(dir, 'f.txt', 'untracked, in the way of the merge\n');
  await expect(mergeBranch(dir, 'feat')).rejects.toThrow(); // git refuses before merging: nothing is in progress
  expect((await status(dir)).merging).toBe(false);
  rmSync(join(dir, 'f.txt'));
  sh(dir, 'checkout', '-q', '--detach');
  await expect(mergeBranch(dir, 'feat')).rejects.toThrow('Check out a branch in the project first');
});

test('threadBranch counts commits to merge', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  branchWith(dir, 'feat', { 'f1.txt': '1\n', 'f2.txt': '2\n' });
  expect(await threadBranch(dir, 'feat')).toEqual({ branch: 'feat', into: 'main', ahead: 2 });
  await expect(threadBranch(dir, 'nope')).rejects.toThrow('Unknown branch');
  sh(dir, 'checkout', '-q', '--detach');
  expect(await threadBranch(dir, 'feat')).toEqual({ branch: 'feat', into: null, ahead: 0 });
});

test('mergeBranch and threadBranch take the branch itself, not a tag or an option of the same name', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  sh(dir, 'tag', 'feat'); // at main's commit: a plain `git merge feat` would pick the tag and merge nothing
  branchWith(dir, 'feat', { 'f.txt': 'f\n' });
  sh(dir, 'update-ref', 'refs/heads/-x', 'refs/heads/feat'); // `git branch` refuses the name; update-ref and a clone do not
  expect(await threadBranch(dir, 'feat')).toEqual({ branch: 'feat', into: 'main', ahead: 1 });
  expect(await mergeBranch(dir, 'feat')).toBe('merged');
  expect(readFileSync(join(dir, 'f.txt'), 'utf8')).toBe('f\n');
  expect(await threadBranch(dir, '-x')).toEqual({ branch: '-x', into: 'main', ahead: 0 });
  expect(await mergeBranch(dir, '-x')).toBe('merged');
});

test('mergeBranch refuses to start while a merge is already in progress', async () => {
  const dir = conflicted(); // `other` is half merged into main
  sh(dir, 'branch', 'third');
  const mergeHead = sh(dir, 'rev-parse', 'MERGE_HEAD');
  await expect(mergeBranch(dir, 'third')).rejects.toThrow('Finish the merge in progress first'); // not 'conflict'
  expect(sh(dir, 'rev-parse', 'MERGE_HEAD')).toBe(mergeHead);
  expect((await status(dir)).merging).toBe(true); // the first merge is untouched
});

/** A thread that owns the worktree `wt`, done and quiet unless `o` says otherwise; `projectId` needn't be the repo's. */
const owner = (wt: string, o: Partial<Thread> = {}) =>
  ({ id: o.id ?? 'T1', projectId: 'P2', title: 't', createdAt: 0, phase: 'done', status: 'idle', build: { worktree: wt, branch: 'wt', plan: '', phases: [], current: 0 }, ...o }) as Thread;

/** The worktree actions' deps around `threads`; `removed` marks the thread the way the conductor does. Each root held twice. */
function wtDeps(threads: Thread[]) {
  const log = { removed: [] as string[], dropped: [] as string[], watched: [] as string[] };
  const d: WorktreeDeps = {
    threads: () => threads,
    watcher: { drop: (k) => (log.dropped.push(k), 2), watch: (k) => void log.watched.push(k) },
    removed: (id) => {
      log.removed.push(id);
      const t = threads.find((x) => x.id === id)!;
      t.build = { ...t.build!, removed: true };
    },
  };
  return { d, log };
}

test('removing a done thread worktree marks the thread removed, whatever project it belongs to', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  const { d, log } = wtDeps([owner(wt)]);
  expect(await wts.removeWorktree(dir, wt.replace(/\\/g, '/'), d)).toHaveLength(1); // git's spelling, as the row sends it
  expect(log).toEqual({ removed: ['T1'], dropped: ['thread:T1', 'thread:T1'], watched: [] });
  expect(existsSync(wt)).toBe(false);
});

test('a thread of another project sharing the repo still has to be done before its worktree goes', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  const { d, log } = wtDeps([owner(wt, { phase: 'build' })]);
  expect((await wts.worktreeRows(dir, d))[1].thread).toEqual({ id: 'T1', title: 't', done: false });
  await expect(wts.removeWorktree(dir, wt, d)).rejects.toThrow('Finish the thread before removing its worktree');
  expect(existsSync(wt)).toBe(true);
  expect(log.dropped).toEqual([]);
});

test('deleting a thread with uncommitted work is refused: nothing is committed, pushed or removed', async () => {
  const { dir, bare } = withOrigin();
  const wt = addWorktree(dir, 'wt');
  const tip = commitFile(wt, 'done.txt', 'd\n');
  put(wt, 'new.txt', 'x\n');
  const { d, log } = wtDeps([owner(wt, { phase: 'build' })]);
  await expect(wts.discardThreadWorktree(dir, d.threads()[0], d)).rejects.toThrow(
    "This thread's worktree has 1 uncommitted change. Commit it from the thread, or discard it in the Git view, then delete the thread.");
  expect(log.removed).toEqual([]);
  expect(existsSync(join(wt, 'new.txt'))).toBe(true);
  expect(sh(wt, 'rev-parse', 'HEAD').trim()).toBe(tip);
  expect(sh(bare, 'branch', '--list', 'wt').trim()).toBe(''); // never pushed
});

test('deleting a thread with a clean worktree removes it without pushing, and keeps the branch and its commits', async () => {
  const { dir, bare } = withOrigin();
  const wt = addWorktree(dir, 'wt');
  const tip = commitFile(wt, 'done.txt', 'd\n');
  const { d, log } = wtDeps([owner(wt)]);
  await wts.discardThreadWorktree(dir, d.threads()[0], d);
  expect(log.removed).toEqual(['T1']);
  expect(existsSync(wt)).toBe(false);
  expect(sh(dir, 'rev-parse', 'refs/heads/wt').trim()).toBe(tip);
  expect(sh(bare, 'branch', '--list', 'wt').trim()).toBe('');
});

// ---- A thread's final Git actions: status, then explicit commit, merge and push, each checked against what the user saw ----

/** A project with an origin and a thread worktree on `ark/t` holding one commit of its own. */
function threadRepo() {
  const { dir, bare } = withOrigin();
  const wt = addWorktree(dir, 'ark/t');
  commitFile(wt, 't.txt', 't\n');
  return { dir, bare, wt, state: () => threadGit(dir, wt, 'ark/t') };
}
const CHANGED = 'The branch or its files changed since you looked. Review the thread state again.';

test('threadGit tells uncommitted files from commits not merged and not pushed', async () => {
  const { dir, wt, state } = threadRepo();
  put(wt, 'u.txt', 'u\n');
  const s = await state();
  expect(s).toMatchObject({ branch: 'ark/t', changes: 1, uncommitted: ['u.txt'], into: 'main', ahead: 1, projectChanges: 0, merging: false, remote: 'origin', upstream: false, unpushed: 1, behind: 0 });
  expect(s.source).toBe(sh(wt, 'rev-parse', 'HEAD').trim());
  expect(s.target).toBe(sh(dir, 'rev-parse', 'HEAD').trim());
  const plain = committed({ 'a.txt': 'a\n' });
  const wt2 = addWorktree(plain, 'ark/x');
  expect(await threadGit(plain, wt2, 'ark/x')).toMatchObject({ remote: null, unpushed: 0, ahead: 0 });
});

test('commitThread commits the worktree with the message, and refuses when the files changed since', async () => {
  const { dir, wt, state } = threadRepo();
  put(wt, 'u.txt', 'u\n');
  const seen = await state();
  put(wt, 'v.txt', 'v\n'); // changed after the user looked
  const before = sh(wt, 'rev-parse', 'HEAD').trim();
  await expect(commitThread(dir, wt, 'ark/t', seen.stamp, 'Finish')).rejects.toThrow(CHANGED);
  expect(sh(wt, 'rev-parse', 'HEAD').trim()).toBe(before);
  const now = await state();
  await commitThread(dir, wt, 'ark/t', now.stamp, 'Finish the page');
  expect(sh(wt, 'log', '-1', '--format=%s').trim()).toBe('Finish the page');
  expect((await state()).changes).toBe(0);
});

test('mergeThread merges into the checked-out branch named, and refuses a moved, dirty or ambiguous target', async () => {
  const { dir, wt, state } = threadRepo();
  const seen = await state();
  commitFile(dir, 'm.txt', 'm\n'); // the target moved
  await expect(mergeThread(dir, wt, 'ark/t', 'main', seen.stamp)).rejects.toThrow(CHANGED);
  put(dir, 'a.txt', 'local edit\n'); // a dirty target
  let s = await state();
  await expect(mergeThread(dir, wt, 'ark/t', 'main', s.stamp)).rejects.toThrow('main has uncommitted changes in the project: commit or discard them first.');
  expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('local edit\n');
  sh(dir, 'checkout', '-q', 'a.txt');
  s = await state();
  await expect(mergeThread(dir, wt, 'ark/t', 'dev', s.stamp)).rejects.toThrow('The project is on main, not dev. Check out the target branch first.');
  sh(dir, 'checkout', '-q', '--detach');
  s = await state();
  expect(s.into).toBeNull();
  await expect(mergeThread(dir, wt, 'ark/t', 'main', s.stamp)).rejects.toThrow('The project has no branch checked out: check out the target branch first.');
  sh(dir, 'switch', '-q', 'main');
  put(wt, 'u.txt', 'u\n');
  s = await state();
  await expect(mergeThread(dir, wt, 'ark/t', 'main', s.stamp)).rejects.toThrow('Commit or discard the worktree changes first.');
  rmSync(join(wt, 'u.txt'));
  s = await state();
  expect(await mergeThread(dir, wt, 'ark/t', 'main', s.stamp)).toBe('merged');
  expect(readFileSync(join(dir, 't.txt'), 'utf8')).toBe('t\n');
  expect((await state()).ahead).toBe(0);
}, 30_000); // many real git calls: slow on Windows

test('mergeThread leaves a conflict in the project for the user to resolve', async () => {
  const { dir, wt, state } = threadRepo();
  commitFile(wt, 'a.txt', 'theirs\n');
  commitFile(dir, 'a.txt', 'ours\n');
  const s = await state();
  expect(await mergeThread(dir, wt, 'ark/t', 'main', s.stamp)).toBe('conflict');
  expect((await status(dir)).merging).toBe(true);
  expect((await state()).merging).toBe(true);
});

test('pushThread pushes to origin and sets the upstream; it never force-pushes over a diverged remote', async () => {
  const { dir, bare, wt, state } = threadRepo();
  let s = await state();
  await pushThread(dir, wt, 'ark/t', s.stamp);
  expect(sh(bare, 'rev-parse', 'ark/t').trim()).toBe(sh(wt, 'rev-parse', 'HEAD').trim());
  expect(await state()).toMatchObject({ upstream: true, remote: 'origin/ark/t', unpushed: 0 });
  const other = cloneOf(bare);
  sh(other, 'switch', '-q', 'ark/t');
  const theirs = commitFile(other, 'o.txt', 'o\n');
  sh(other, 'push', '-q', 'origin', 'ark/t');
  commitFile(wt, 'w.txt', 'w\n');
  sh(wt, 'fetch', '-q');
  s = await state();
  expect(s).toMatchObject({ unpushed: 1, behind: 1 });
  await expect(pushThread(dir, wt, 'ark/t', s.stamp)).rejects.toThrow('origin/ark/t has 1 commit this branch lacks: pull or merge it first. Ark never force-pushes.');
  expect(sh(bare, 'rev-parse', 'ark/t').trim()).toBe(theirs);
});

test('pushThread without a remote says so, and refuses when the branch moved since', async () => {
  const plain = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(plain, 'ark/x');
  commitFile(wt, 'x.txt', 'x\n');
  await expect(pushThread(plain, wt, 'ark/x', (await threadGit(plain, wt, 'ark/x')).stamp)).rejects.toThrow('No remote named origin. Add one from the terminal to push.');
  const { dir, wt: wt2, state } = threadRepo();
  const seen = await state();
  commitFile(wt2, 'later.txt', 'l\n');
  await expect(pushThread(dir, wt2, 'ark/t', seen.stamp)).rejects.toThrow(CHANGED);
});

test('a worktree git refuses to remove keeps its thread and its watch', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  put(wt, 'new.txt', 'x\n');
  const { d, log } = wtDeps([owner(wt)]);
  await expect(wts.removeWorktree(dir, wt, d)).rejects.toThrow(/untracked|modified/);
  expect(log).toEqual({ removed: [], dropped: ['thread:T1'], watched: ['thread:T1', 'thread:T1'] });
});

test('pruning a worktree deleted outside Ark marks its thread removed', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  const keep = addWorktree(dir, 'keep');
  rmSync(wt, { recursive: true, force: true });
  const { d, log } = wtDeps([owner(wt), owner(keep, { id: 'T2' })]);
  expect(await wts.pruneWorktrees(dir, d)).toHaveLength(2);
  expect(log.removed).toEqual(['T1']);
});

test('the removal waits for the worktree folder queue, and a status there waits for it', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  const { d } = wtDeps([owner(wt)]);
  const removal = wts.removeWorktree(dir, wt, d);
  const seen = queued(wt, async () => existsSync(join(wt, 'a.txt'))); // queued after the removal: runs once it is over
  await removal;
  expect(await seen).toBe(false);
});

test('a folder held open: git drops the entry but not the folder, and the thread is still marked removed', async () => {
  const dir = committed({ 'a.txt': 'a\n' });
  const wt = addWorktree(dir, 'wt');
  const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e3)'], { cwd: wt, stdio: 'ignore' });
  try {
    await new Promise((ok, fail) => holder.once('spawn', ok).once('error', fail));
    const { d, log } = wtDeps([owner(wt)]);
    await expect(wts.removeWorktree(dir, wt, d)).rejects.toThrow(wts.IN_USE);
    expect(log).toEqual({ removed: ['T1'], dropped: ['thread:T1', 'thread:T1'], watched: [] }); // never watched again
    expect(await wts.worktreeRows(dir, d)).toHaveLength(1);
    expect(existsSync(wt)).toBe(true); // the empty folder git could not delete
  } finally {
    holder.kill();
    await new Promise((ok) => (holder.exitCode !== null ? ok(null) : holder.once('exit', ok)));
  }
});

test('commit refuses when a previously dirty file changes contents', async () => {
  const { dir, wt, state } = threadRepo();
  put(wt, 'u.txt', 'first\n');
  const seen = await state();
  put(wt, 'u.txt', 'second\n');
  await expect(commitThread(dir, wt, 'ark/t', seen.stamp, 'Finish')).rejects.toThrow(CHANGED);
  expect(readFileSync(join(wt, 'u.txt'), 'utf8')).toBe('second\n');
});
