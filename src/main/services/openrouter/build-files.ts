import { createHash } from 'node:crypto';
import {
  closeSync, fstatSync, lstatSync, mkdirSync, opendirSync, openSync, readSync, realpathSync, writeFileSync, type BigIntStats,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { ApprovalRequest } from '@shared/permissions';
import { writeAtomic } from '../files';
import { normEntry, resolveInside } from '../files/guard';
import { obj } from '../json';

function tool(name: string, description: string, ...fields: string[]) {
  const properties = Object.fromEntries(['path', ...fields].map((key) => [key, { type: 'string' }]));
  return {
    type: 'function',
    function: { name, description, parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false } },
  };
}

export const BUILD_TOOLS = [
  tool('list_directory', 'List a worktree directory. Use "." for the root and relative paths elsewhere.'),
  tool('read_file', 'Read a UTF-8 worktree file by relative path, up to 128 KiB. Read a file before you edit or overwrite it.'),
  tool('write_file', 'Create or replace a UTF-8 file by relative path. Read existing files first. Limit 128 KiB.', 'content'),
  tool('edit_file', 'Replace exactly one literal old_string with new_string in a previously read relative path.', 'old_string', 'new_string'),
];

type Approve = (request: ApprovalRequest, detail: string) => Promise<boolean>;
type Target = { absolute: string; parents: string; file?: BigIntStats };
const MAX_BYTES = 128 * 1024;
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i;
const PRIVATE = /^(?:\.git|\.claude|\.codex|\.ssh|\.aws|\.azure|\.kube|\.gnupg|\.docker|\.config|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.htpasswd|\.env|id_(?:rsa|dsa|ecdsa|ed25519))(?:\.|$)/i;
const SECRET = /(?:^|[._-])(?:env|credentials?|secrets?|tokens?|api[_-]?key|private[_-]?key|service[_-]?account|pem|key|pfx|p12|jks|keystore|tfstate)(?:[._-]|$)/i;
const SOURCE = /\.(?:[cm]?[jt]sx?|py|rb|cs|fs|go|rs|java|kt|c|cpp|h|hpp|php|swift|vue|svelte|dart|css|scss|less)$/i;
/** Written by hand, a lock file could bring in a package the user never allowed: npm ci installs whatever it says. */
const NPM_LOCK = /(?:^|\/)(?:package-lock|npm-shrinkwrap)\.json$/i;
const KEY_MATERIAL = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:or-|ant-|proj-)?[\w-]{20,}|gh[pousr]_[\w]{24,}|github_pat_\w{24,}|AKIA[A-Z0-9]{16})/;

/** Only local, fixed messages are safe to send back to the model. */
class ToolError extends Error {}
const denied = () => new ToolError('Path is unavailable or protected.');
const changed = () => new ToolError('File changed. Read it again before editing.');
const identity = (stat: BigIntStats) => `${stat.dev}:${stat.ino}`;
const canonical = (path: string) => {
  const actual = realpathSync.native(path);
  return process.platform === 'win32' ? actual.toLowerCase() === path.toLowerCase() : actual === path;
};

function allowed(name: string): boolean {
  return !!name && !/[ .]$|[<>:"|?*\\/\p{Cc}\p{Cf}\p{Cs}]|~\d/u.test(name) &&
    !DEVICE.test(name) && !PRIVATE.test(name) && (!SECRET.test(name) || SOURCE.test(name));
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value.includes('\0') || /\p{Cs}/u.test(value) || Buffer.byteLength(value) > MAX_BYTES) {
    throw new ToolError('Expected UTF-8 text up to 128 KiB.');
  }
  if (KEY_MATERIAL.test(value)) throw denied();
  return value;
}

/** Check the opened file too. Do not follow a swapped link or allocate based on an unbounded file size. */
function snapshot({ absolute, file, parents }: Target) {
  if (!file) return undefined;
  if (file.size > MAX_BYTES) throw new ToolError('File exceeds 128 KiB.');
  const fd = openSync(absolute, 'r');
  try {
    const stat = fstatSync(fd, { bigint: true });
    if (identity(stat) !== identity(file) || stat.nlink !== 1n || stat.size !== file.size) throw changed();
    const bytes = Buffer.alloc(Number(file.size));
    if (readSync(fd, bytes) !== bytes.length) throw changed();
    const contents = text(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const digest = createHash('sha256').update(bytes).digest('hex');
    const version = `${parents}:${identity(stat)}:${stat.mtimeNs}:${stat.ctimeNs}:${digest}`;
    return { contents, version, bom: bytes.length >= 3 && bytes.readUIntBE(0, 3) === 0xefbbbf };
  } finally {
    closeSync(fd);
  }
}

/** Git checks files out with CRLF on Windows while models write LF: follow the file, unless its line endings are mixed. */
function likeFile(contents: string, value: string): string {
  return /\r\n/.test(contents) && !/(?<!\r)\n/.test(contents) ? value.replace(/\r?\n/g, '\r\n') : value;
}

function edit(contents: string, args: Record<string, unknown>): string {
  const old = likeFile(contents, text(args.old_string));
  const offset = contents.indexOf(old);
  if (!old || offset < 0 || offset !== contents.lastIndexOf(old)) throw new ToolError('old_string must match exactly once.');
  return text(contents.slice(0, offset) + likeFile(contents, text(args.new_string)) + contents.slice(offset + old.length));
}

function list(directory: string): string {
  const dir = opendirSync(directory);
  const entries: string[] = [];
  let bytes = 0;
  try {
    for (let scanned = 0; scanned < 1000; scanned++) {
      const item = dir.readSync();
      if (!item) return entries.sort().join('\n');
      if (!allowed(item.name) || item.isSymbolicLink()) continue;
      const stat = lstatSync(join(directory, item.name));
      if (!stat.isDirectory() && !(stat.isFile() && stat.nlink === 1)) continue;
      bytes += Buffer.byteLength(item.name) + 2;
      if (entries.length >= 250 || bytes > 16_384) break;
      entries.push(item.name + (stat.isDirectory() ? '/' : ''));
    }
    return [...entries.sort(), '[listing truncated]'].join('\n');
  } finally {
    dir.closeSync();
  }
}

/** A builder gets one of these per worktree session. No shell, deletion or external path operations. */
export class BuildFiles {
  private readonly rootId: string;
  private readonly versions = new Map<string, string>();

  constructor(private readonly root: string) {
    try {
      this.root = resolve(root);
      if (!isAbsolute(root) || !canonical(this.root)) throw denied();
      const stat = lstatSync(this.root, { bigint: true });
      if (!stat.isDirectory()) throw denied();
      this.rootId = identity(stat);
    } catch {
      throw denied();
    }
  }

  /** A new turn no longer has the contents earlier turns read: files must be read again before a change. */
  startTurn(): void {
    this.versions.clear();
  }

  /** Recheck each component, including links inside the worktree and aliases of protected names. */
  private target(rel: string, directory = false): Target {
    const root = lstatSync(this.root, { bigint: true });
    if (!root.isDirectory() || identity(root) !== this.rootId || !canonical(this.root)) throw denied();
    const parts = rel ? rel.split('/') : [];
    if (!parts.every(allowed)) throw denied();
    let path = this.root;
    let parents = this.rootId;
    let file: BigIntStats | undefined;
    const absolute = join(this.root, rel);
    for (const part of parts) {
      path = join(path, part);
      const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      if (!stat) break;
      if (stat.isSymbolicLink() || !canonical(path)) throw denied();
      if (!directory && path === absolute) {
        if (!stat.isFile() || stat.nlink !== 1n) throw denied();
        file = stat;
      } else {
        if (!stat.isDirectory()) throw denied();
        parents += '/' + identity(stat);
      }
    }
    return { absolute: resolveInside(this.root, rel), parents, file };
  }

  async execute(name: string, args: unknown, approve: Approve, signal: AbortSignal): Promise<string> {
    try {
      if (signal.aborted) throw new ToolError('Build cancelled.');
      const input = obj(args);
      if (!input || !BUILD_TOOLS.some((item) => item.function.name === name)) throw new ToolError('Invalid file tool or arguments.');
      const listing = name === 'list_directory';
      const path = input.path;
      const rel = listing && (path === undefined || path === '.' || path === '') ? '' : normEntry(path);
      const target = this.target(rel, listing);
      if (listing) return list(target.absolute);
      const before = snapshot(target);
      if (name === 'read_file') {
        if (!before) throw new ToolError('File not found.');
        this.versions.set(rel, before.version);
        return before.contents;
      }
      if (NPM_LOCK.test(rel)) throw new ToolError('Ark updates the npm lock file. Edit package.json instead.');
      if (before && !this.versions.has(rel)) throw new ToolError('Use read_file before modifying an existing file.');
      if (this.versions.get(rel) !== before?.version) throw changed();
      const editing = name === 'edit_file';
      if (editing && !before) throw new ToolError('File not found.');
      const content = editing ? edit(before!.contents, input) : likeFile(before?.contents ?? '', text(input.content));
      const bytes = Buffer.from((before?.bom ? '\ufeff' : '') + content);
      if (bytes.length > MAX_BYTES) throw new ToolError('File exceeds 128 KiB.');
      const request: ApprovalRequest = {
        engine: 'openrouter', tool: editing ? 'Edit' : 'Write', input: { file_path: target.absolute }, cwd: this.root,
      };
      const action = editing ? 'Edit' : before ? 'Replace' : 'Create';
      if (!await approve(request, `${action} ${rel} (${bytes.length} bytes)`)) throw new ToolError('File change denied.');
      const current = this.target(rel);
      if (current.parents !== target.parents || snapshot(current)?.version !== before?.version) throw changed();
      if (signal.aborted) throw new ToolError('Build cancelled.');
      if (before) writeAtomic(current.absolute, bytes);
      else {
        mkdirSync(dirname(current.absolute), { recursive: true });
        writeFileSync(current.absolute, bytes, { flag: 'wx' });
      }
      this.versions.delete(rel);
      try {
        // The model knows what it just wrote: another edit needs no new read, unless something else changed the file since.
        const saved = snapshot(this.target(rel));
        if (saved?.contents === content) this.versions.set(rel, saved.version);
      } catch {
        // the file is saved: the next edit only has to read it again
      }
      return 'File saved.';
    } catch (error) {
      return 'Error: ' + (error instanceof ToolError ? error.message : 'File operation failed. Check path and UTF-8 encoding.');
    }
  }
}
