import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BUILD_TOOLS, BuildFiles } from '../../src/main/services/openrouter/build-files';

let dir: string;
let root: string;
let outside: string;
let files: BuildFiles;
let controller: AbortController;
const approve = vi.fn(async () => true);
const execute = (name: string, args: unknown) => files.execute(name, args, approve, controller.signal);
const read = (path: string) => execute('read_file', { path });
const write = (path: string, content = 'new') => execute('write_file', { path, content });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ark-build-files-'));
  root = join(dir, 'worktree');
  outside = join(dir, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
  writeFileSync(join(outside, 'file.txt'), 'private');
  files = new BuildFiles(root);
  controller = new AbortController();
  approve.mockReset();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('only exposes file operations, with structured approval metadata and a relative description', async () => {
  expect(BUILD_TOOLS.map((entry) => entry.function.name)).toEqual(['list_directory', 'read_file', 'write_file', 'edit_file']);
  const path = 'src/main.ts';
  await expect(write(path)).resolves.toBe('File saved.');
  expect(approve).toHaveBeenCalledWith({
    engine: 'openrouter', tool: 'Write', input: { file_path: join(root, path) }, cwd: root,
  }, 'Create src/main.ts (3 bytes)');
  expect(await execute('list_directory', { path: '.' })).toBe('src/');
  expect(await execute('list_directory', { path: 'src' })).toBe('main.ts');
  expect(await read(path)).toBe('new');
  expect(await write(path, 'updated')).toBe('File saved.');
  expect(await read(path)).toBe('updated');
  expect(await execute('delete_file', { path })).toMatch(/^Error/);
  expect(await execute('shell', { command: 'dir' })).toMatch(/^Error/);
  expect(approve).toHaveBeenCalledTimes(2);
});

test('requires a fresh read and a unique literal match, preserving BOM and CRLF', async () => {
  const path = 'text.txt';
  const edit = (old_string: string) => execute('edit_file', { path, old_string, new_string: '$&' });
  writeFileSync(join(root, path), '\ufeffaaa\r\n123');
  expect(await write(path)).toMatch(/read_file/);
  expect(await edit('123')).toMatch(/read_file/);
  expect(await read(path)).toBe('aaa\r\n123');
  for (const bad of ['', 'unmatched', 'aa']) expect(await edit(bad)).toMatch(/exactly once/);
  expect(approve).not.toHaveBeenCalled();
  expect(await edit('123')).toBe('File saved.');
  expect(approve).toHaveBeenCalledWith(expect.objectContaining({ tool: 'Edit' }), expect.stringContaining(path));
  expect(readFileSync(join(root, path), 'utf8')).toBe('\ufeffaaa\r\n$&');
});

test('matches and writes the line endings of the file when the model sends LF', async () => {
  const file = join(root, 'crlf.ts');
  writeFileSync(file, 'a\r\nb\r\nc\r\n');
  await read('crlf.ts');
  expect(await execute('edit_file', { path: 'crlf.ts', old_string: 'a\nb', new_string: 'a\nx\nb' })).toBe('File saved.');
  expect(readFileSync(file, 'utf8')).toBe('a\r\nx\r\nb\r\nc\r\n');
  expect(await write('crlf.ts', 'one\ntwo\r\n')).toBe('File saved.');
  expect(readFileSync(file, 'utf8')).toBe('one\r\ntwo\r\n');
  // Mixed endings have no rule to follow: only the exact text matches.
  writeFileSync(file, 'a\r\nb\nc');
  await read('crlf.ts');
  expect(await execute('edit_file', { path: 'crlf.ts', old_string: 'a\nb', new_string: 'x' })).toMatch(/exactly once/);
  expect(await execute('edit_file', { path: 'crlf.ts', old_string: 'b\nc', new_string: 'b\nd' })).toBe('File saved.');
  expect(readFileSync(file, 'utf8')).toBe('a\r\nb\nd');
});

test('edits a file again without a new read, until something else changes it', async () => {
  const file = join(root, 'twice.ts');
  const edit = (old_string: string, new_string: string) => execute('edit_file', { path: 'twice.ts', old_string, new_string });
  expect(await write('twice.ts', 'one two')).toBe('File saved.');
  expect(await edit('one', '1')).toBe('File saved.');
  expect(await edit('two', '2')).toBe('File saved.');
  expect(readFileSync(file, 'utf8')).toBe('1 2');
  writeFileSync(file, 'by the user 2');
  expect(await edit('2', '3')).toMatch(/changed/);
  expect(readFileSync(file, 'utf8')).toBe('by the user 2');
});

test('rejects invalid relative paths, aliases, device names, secrets and streams before approval', async () => {
  for (const path of [
    '', '.', '..', '../out', 'folder/../out', './file', 'a//b', '/tmp/test', 'C:tmp', 'C:\\tmp', '\\\\server\\share',
    'file:stream', 'nul.txt', 'CONIN$', 'LPT1 .txt', 'COM²', 'CLAUDE~1/a', '.git. /config', 'foo./test', 'foo\0bar',
    '.git/config', '.Claude/settings.json', 'folder/.codex/x', '.env.local', '.env.example', '.env.ts', 'id_rsa', '.ssh/id_ed25519',
    '.npmrc', '.aws/a', 'secrets.json', 'token.json', 'credentials.json', 'private.pem', 'xx.key', 'keystore.pfx',
  ]) {
    expect(await write(path), path).toMatch(/^Error/);
    expect(await read(path), path).toMatch(/^Error/);
  }
  expect(approve).not.toHaveBeenCalled();
});

test('allows source modules named after tokens, keys and environment variables', async () => {
  for (const path of ['src/shared/tokens.ts', 'src/env.ts', 'key.ts', 'styles/tokens.css']) {
    expect(await write(path, 'export const limit = 100;')).toBe('File saved.');
    expect(await read(path)).toBe('export const limit = 100;');
  }
  expect(await execute('list_directory', { path: 'src/shared' })).toBe('tokens.ts');
});

test('hides sensitive entries, junctions and hard links in listings, and refuses direct access', async () => {
  for (const name of ['.git', '.codex', '.claude', '.env', 'secrets', 'src']) mkdirSync(join(root, name));
  symlinkSync(join(root, 'src'), join(root, 'alias'), 'junction');
  symlinkSync(outside, join(root, 'external'), 'junction');
  linkSync(join(outside, 'file.txt'), join(root, 'link.txt'));
  writeFileSync(join(root, 'token.json'), 'private');
  expect(await execute('list_directory', {})).toBe('src/');
  for (const path of ['alias', 'external', '.codex', '.claude', '.git', '.env', 'secrets']) {
    expect(await execute('list_directory', { path })).toMatch(/^Error/);
    expect(await write(path + '/file.txt')).toMatch(/^Error/);
  }
  expect(await read('external/file.txt')).toMatch(/^Error/);
  expect(await read('link.txt')).toMatch(/^Error/);
  expect(await write('link.txt')).toMatch(/^Error/);
  expect(readFileSync(join(outside, 'file.txt'), 'utf8')).toBe('private');
  expect(approve).not.toHaveBeenCalled();
});

test('denial, approval exceptions and cancellation never create a parent directory', async () => {
  approve.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error(root))
    .mockImplementationOnce(async () => { controller.abort(); return true; });
  expect(await write('src/new')).toMatch(/denied/);
  expect(await write('src/new')).not.toContain(root);
  expect(await write('src/new')).toMatch(/cancelled/);
  expect(await write('src/new')).toMatch(/cancelled/);
  expect(existsSync(join(root, 'src'))).toBe(false);
  expect(approve).toHaveBeenCalledTimes(3);
});

test('preserves concurrent changes before and during approval, including new files', async () => {
  const file = join(root, 'file.txt');
  writeFileSync(file, 'abc');
  await read('file.txt');
  writeFileSync(file, 'def');
  expect(await write('file.txt')).toMatch(/changed/);
  expect(approve).not.toHaveBeenCalled();
  await read('file.txt');
  approve.mockImplementationOnce(async () => { writeFileSync(file, 'ghi'); return true; });
  expect(await write('file.txt')).toMatch(/changed/);
  expect(readFileSync(file, 'utf8')).toBe('ghi');
  approve.mockImplementationOnce(async () => { writeFileSync(join(root, 'created'), 'user'); return true; });
  expect(await write('created')).toMatch(/changed/);
  expect(readFileSync(join(root, 'created'), 'utf8')).toBe('user');
});

test('never writes the npm lock file, and a new turn has to read a file again', async () => {
  for (const path of ['package-lock.json', 'web/npm-shrinkwrap.json']) expect(await write(path, '{}')).toMatch(/Edit package.json instead/);
  expect(approve).not.toHaveBeenCalled();
  writeFileSync(join(root, 'a.ts'), 'a');
  await read('a.ts');
  files.startTurn();
  expect(await write('a.ts', 'b')).toMatch(/read_file/);
  await read('a.ts');
  expect(await write('a.ts', 'b')).toBe('File saved.');
});

test('rejects a parent junction and worktree replacement during approval', async () => {
  approve.mockImplementationOnce(async () => { symlinkSync(outside, join(root, 'src'), 'junction'); return true; });
  expect(await write('src/danger')).toMatch(/^Error/);
  approve.mockImplementationOnce(async () => {
    renameSync(root, join(dir, 'old'));
    symlinkSync(outside, root, 'junction');
    return true;
  });
  expect(await write('danger')).toMatch(/^Error/);
  expect(await read('file.txt')).toMatch(/^Error/);
  expect(() => new BuildFiles(root)).toThrow(/protected/);
  expect(existsSync(join(outside, 'danger'))).toBe(false);
});

test('rejects oversized, non-text and private-key content and bounds directory output', async () => {
  const path = 'data';
  for (const data of ['a\0b', 'é'.repeat(65_537), '-----BEGIN PRIVATE KEY-----']) {
    expect(await write(path, data)).toMatch(/^Error/);
    writeFileSync(join(root, path), data);
    expect(await read(path)).toMatch(/^Error/);
  }
  writeFileSync(join(root, path), Buffer.from([0xc3, 0x28]));
  expect(await read(path)).toMatch(/^Error/);
  expect(approve).not.toHaveBeenCalled();
  for (let i = 0; i < 260; i++) writeFileSync(join(root, 'document-' + i), '');
  const listing = await execute('list_directory', {});
  expect(listing).toContain('[listing truncated]');
  expect(listing.split('\n')).toHaveLength(251);
});
