import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { DRAFTER, extractAgentFile, extractPrompt, PROMPT_WRITER, promptRequest, type PromptBrief } from '@shared/agent-draft';
import { checkUploads, kindOf, type Upload } from '@shared/attachments';
import { cleanBounds } from '@shared/browser';
import { AGENT_ID_RE, agentId as slug, parseAgentFile, splitFrontmatter, validateAgent } from '@shared/agent-file';
import { rootKey, UUID_RE } from '@shared/files';
import { permissionMode } from '@shared/permissions';
import type { ShellOption } from '@shared/terminal';
import type { Reaction } from '@shared/thread';
import type { SkillInfo } from '@shared/types';
import type { AgentRunner } from '../services/agent-runner';
import { isOpenRouterChatModel } from '@shared/openrouter';
import type { OpenRouterClient } from '../services/openrouter/client';
import { type Avatars, IMAGE_MAX, imageOf } from '../services/avatars';
import { adoptReadyTeam, assignAgent } from '@shared/agent-teams';
import { AgentTeamsStore } from '../services/agent-teams';
import { importAgent, importableAgents, type Catalog } from '../services/catalog';
import { engineStatus, mergeEngines, readEngines, validateEngines, writeEngines } from '../services/engines/config';
import { BrowserViews } from '../services/browser/views';
import { run } from '../services/exec';
import { normEntry, normRel, normRels, resolveInside, rootDir, rootRef } from '../services/files/guard';
import { readChatFile } from '../services/files/chat-file';
import { createEntry, listDir, readText, renameEntry, statFile, trashEntry, writeText } from '../services/files/ops';
import { RootWatcher } from '../services/files/watch';
import { markIgnored } from '../services/files/ignored';
import * as git from '../services/git/repo';
import { checkFinalAction, gitRoot } from '../services/git/rules';
import { discardThreadWorktree, pruneWorktrees, removeWorktree, worktreeRows, type WorktreeDeps } from '../services/git/worktrees';
import type { HistoryStore } from '../services/history';
import { listShells, termData, Terminals, termSize, type Shell } from '../services/terminals';
import { readContextMode, writeContextMode, readHandoffThresholds, writeHandoffThreshold, readHead, writeHead, readView, writeView, readTheme, writeTheme } from '../services/settings';
import { arkSkillDir, importSkill, type SkillEntry } from '../services/skills';
import {
  connectStatusline,
  disconnectStatusline,
  statuslineStatus,
  type StatuslinePaths,
} from '../services/statusline';
import type { Conductor } from '../services/threads/conductor';
import type { ThreadStore } from '../services/threads/store';
import type { UsageService } from '../services/usage';

type Deps = {
  openrouter: OpenRouterClient;
  win: BrowserWindow;
  usage: UsageService;
  history: HistoryStore;
  statusline: Promise<StatuslinePaths>;
  userData: string;
  catalog: Catalog;
  avatars: Avatars;
  codexModels: () => Promise<string[]>;
  runner: AgentRunner;
  store: ThreadStore;
  conductor: Conductor;
  skills: () => SkillEntry[];
  claudeConfigDir: () => string;
  tempDir: string;
};

const ID = AGENT_ID_RE;
const UUID = UUID_RE;

function agentId(v: unknown): string {
  if (typeof v !== 'string' || !ID.test(v)) throw new Error('invalid agent id');
  return v;
}

function chatId(v: unknown): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new Error('invalid chat id');
  return v;
}

function uuid(v: unknown, what: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new Error(`invalid ${what} id`);
  return v;
}

// A message the user typed: 1..100 000 characters (chat and thread messages alike).
function messageText(v: unknown): string {
  if (typeof v !== 'string' || v.length < 1 || v.length > 100_000) throw new Error('invalid message');
  return v;
}

// Files a user attached: at most a few, each a kind Ark takes and a size it can pass on. Bytes may arrive as an ArrayBuffer.
function uploads(v: unknown): Upload[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new Error('invalid files');
  const files = v.map((f): Upload => {
    const o = f as { name?: unknown; bytes?: unknown } | null;
    const bytes = o?.bytes instanceof ArrayBuffer ? new Uint8Array(o.bytes) : o?.bytes;
    if (typeof o?.name !== 'string' || !(bytes instanceof Uint8Array)) throw new Error('invalid files');
    return { name: basename(o.name), bytes };
  });
  const problem = checkUploads(files.map((f) => ({ name: f.name, size: f.bytes.byteLength })));
  if (problem) throw new Error(problem);
  return files;
}

function agentIds(v: unknown): string[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 20 || !v.every((x) => typeof x === 'string' && ID.test(x))) {
    throw new Error('invalid agent ids');
  }
  return v as string[];
}

function seq(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new Error('invalid message number');
  return v;
}

function reaction(v: unknown): Reaction {
  if (v !== '👍' && v !== '👎') throw new Error('invalid reaction');
  return v;
}

function bool(v: unknown): boolean {
  if (typeof v !== 'boolean') throw new Error('Invalid answer');
  return v;
}

// A branch name or a worktree path from the renderer: main checks it against git's own lists, this only bounds it.
function branchArg(v: unknown): string {
  if (typeof v !== 'string' || v.length < 1 || v.length > 255 || v.includes('\0')) throw new Error('Invalid branch name');
  return v;
}

/** The `stamp` of a ThreadGit the renderer showed: main compares it with the state it reads again. */
function stampArg(v: unknown): string {
  if (typeof v !== 'string' || !/^[0-9a-f]{40}$/.test(v)) throw new Error('Invalid Git state');
  return v;
}

function pathArg(v: unknown): string {
  if (typeof v !== 'string' || v.length < 1 || v.length > 1024 || v.includes('\0')) throw new Error('Invalid path');
  return v;
}

function projectDir(v: unknown): string {
  if (typeof v !== 'string' || !isAbsolute(v)) throw new Error('invalid project folder');
  let isDir = false;
  try {
    isDir = statSync(v).isDirectory();
  } catch {
    // missing: handled below
  }
  if (!isDir) throw new Error('invalid project folder');
  return v;
}

export function registerIpc({ win, usage, history, statusline, userData, catalog, avatars, codexModels, runner, store, conductor, skills, claudeConfigDir, tempDir, openrouter }: Deps): void {
  const agentTeams = new AgentTeamsStore(join(userData, 'agent-teams.json'));
  // Only Ark's own window may call in; payloads are validated per channel.
  const handle = (channel: string, fn: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e: IpcMainInvokeEvent, ...args: unknown[]) => {
      if (e.sender !== win.webContents) throw new Error('unknown sender');
      return fn(...args);
    });

  handle('usage:get', () => usage.ready());
  handle('usage:refresh', () => usage.refresh());
  handle('history:get', () => history.days());
  handle('statusline:status', async () => statuslineStatus(await statusline));
  handle('statusline:connect', async () => connectStatusline(await statusline));
  handle('statusline:disconnect', async () => disconnectStatusline(await statusline));
  handle('settings:get-theme', () => readTheme(userData));
  handle('settings:set-theme', (t) => {
    if (t !== 'system' && t !== 'light' && t !== 'dark') throw new Error('invalid theme');
    writeTheme(userData, t);
  });
  // the window buttons are drawn by Windows over the title bar: they follow the theme the renderer resolved
  handle('settings:title-bar', (light) => {
    win.setTitleBarOverlay(light === true ? { color: '#F6F7F8', symbolColor: '#2C3036' } : { color: '#070809', symbolColor: '#C9CDD3' });
  });
  handle('settings:get-view', () => readView(userData));
  handle('settings:set-view', (v) => {
    if (v !== 'compact' && v !== 'detailed') throw new Error('invalid view');
    writeView(userData, v);
  });

  handle('settings:get-handoff-thresholds', () => readHandoffThresholds(userData));
  handle('settings:set-handoff-threshold', (engine, percent) => {
    if ((engine !== 'claude' && engine !== 'codex') || typeof percent !== 'number') throw new Error('invalid handoff threshold');
    writeHandoffThreshold(userData, engine, percent);
  });
  handle('settings:get-context-mode', () => readContextMode(userData));
  handle('settings:set-context-mode', (m) => {
    if (m !== 'handoff' && m !== 'compact') throw new Error('invalid context mode');
    writeContextMode(userData, m);
  });

  handle('catalog:list', () => catalog.list());
  handle('catalog:teams', () => catalog.teams());
  handle('catalog:add-team', (id) => {
    if (typeof id !== 'string') throw new Error('Unknown team');
    const result = catalog.addTeam(id);
    const ready = catalog.teams().find((t) => t.id === id);
    if (ready) agentTeams.write(adoptReadyTeam(agentTeams.read(), { id, name: ready.name }, catalog.presentIds(id)));
    return result;
  });
  handle('catalog:template', (teamId, agentId) => {
    if (typeof teamId !== 'string' || typeof agentId !== 'string') throw new Error('Unknown template');
    return catalog.template(teamId, agentId);
  });
  handle('catalog:agent-teams', () => {
    // No teams yet (no file, or an empty one): agents already in the catalog from a ready team get that team.
    // ponytail: deleting every team brings the ready team back on the next load; add a marker if that bites.
    const current = agentTeams.read();
    if (current.teams.length === 0) {
      let t = current;
      for (const ready of catalog.teams()) {
        const ids = catalog.presentIds(ready.id);
        if (ids.length) t = adoptReadyTeam(t, ready, ids);
      }
      return agentTeams.write(t);
    }
    return agentTeams.read();
  });
  handle('catalog:save-agent-teams', (t) => agentTeams.write(t));
  handle('catalog:update-team', (id) => {
    if (typeof id !== 'string') throw new Error('Unknown team');
    const result = catalog.updateTeam(id);
    for (const agent of result.updated) avatars.remove(agent);
    return result;
  });
  handle('head:get', () => readHead(userData));
  handle('head:save', (settings) => writeHead(userData, settings));
  handle('catalog:importable', () => importableAgents(claudeConfigDir()));
  handle('catalog:pick-image', async () => {
    const picked = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (picked.canceled || !picked.filePaths[0]) return null;
    if (statSync(picked.filePaths[0]).size > IMAGE_MAX) throw new Error('The image is larger than 512 KB');
    return imageOf(readFileSync(picked.filePaths[0]));
  });
  handle('catalog:image', (id) => avatars.read(agentId(id)));
  handle('catalog:save', (a, image) => {
    const r = validateAgent(a);
    if (!r.ok) throw new Error(r.error);
    const id = agentId(r.agent.id);
    // Check first, write after: a refused save must not touch the avatar on disk.
    if (r.agent.avatar === 'custom' && !image && (image === null || !avatars.read(id))) throw new Error('Choose an image first');
    catalog.save(r.agent);
    if (r.agent.avatar !== 'custom' || image === null) avatars.remove(id);
    else if (image !== undefined) avatars.write(id, image);
  });
  handle('catalog:remove', (id) => { const safeId = agentId(id); catalog.remove(safeId); avatars.remove(safeId); agentTeams.write(assignAgent(agentTeams.read(), safeId, null)); });
  handle('catalog:import', (path) => {
    // Only a file Ark itself listed as importable, never an arbitrary path.
    const ok = typeof path === 'string' && importableAgents(claudeConfigDir()).some((i) => resolve(i.path) === resolve(path));
    if (!ok) throw new Error('not an importable agent');
    return importAgent(path as string);
  });
  handle('catalog:draft', async (description) => {
    if (typeof description !== 'string' || description.length < 1 || description.length > 2000) throw new Error('invalid description');
    const names = skills().map((s) => s.name);
    // An empty folder of Ark's own: the shared temp dir may hold other software's CLAUDE.md or .claude/.
    const dir = join(tempDir, 'ark', 'drafter');
    mkdirSync(dir, { recursive: true });
    const reply = await runner.oneShot(DRAFTER, dir, 'Skills available: ' + names.join(', ') + '\n\nThe agent I need: ' + description);
    const file = extractAgentFile(reply);
    const name = file ? splitFrontmatter(file)?.data.name : undefined;
    const r = file ? parseAgentFile(file, slug(typeof name === 'string' ? name : '')) : undefined;
    if (!r?.ok) throw new Error('The draft was not a valid agent file: ' + (r ? r.error : 'no agent file in the reply'));
    return { ...r.agent, skills: r.agent.skills.filter((s) => names.includes(s)) }; // drop skills the drafter made up
  });
  handle('catalog:write-prompt', async (brief) => {
    const b = brief as Partial<PromptBrief> | null;
    const text = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
    if (!b || !text(b.name, 200) || !text(b.description, 4000) || !text(b.alias ?? '', 200) || !text(b.role ?? '', 200) || !text(b.prompt ?? '', 50000)
      || (b.permissions !== 'read-only' && b.permissions !== 'build') || !Array.isArray(b.skills) || b.skills.length > 100 || !b.skills.every((x) => text(x, 200))) throw new Error('invalid agent');
    if (!(b.alias?.trim() || b.role?.trim() || b.description?.trim())) throw new Error('Give the agent a name, a role or a task first');
    const dir = join(tempDir, 'ark', 'drafter'); // an empty folder of Ark's own, as for catalog:draft
    mkdirSync(dir, { recursive: true });
    const prompt = extractPrompt(await runner.oneShot(PROMPT_WRITER, dir, promptRequest(b as PromptBrief)));
    if (!prompt) throw new Error('The writer sent back no prompt');
    return prompt;
  });
  handle('skills:list', (): SkillInfo[] => skills().map(({ name, source, description }) => ({ name, source, description })));
  // The folder that came back 'exists' stays here so replace() needs no path from the renderer.
  const arkSkills = join(userData, 'skills');
  let keptSkill: string | null = null;
  handle('skills:import', async () => {
    keptSkill = null;
    const picked = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return { status: 'cancelled' };
    const r = importSkill(picked.filePaths[0], arkSkills);
    if (r.status === 'exists') keptSkill = picked.filePaths[0];
    return r;
  });
  handle('skills:replace', () => {
    if (!keptSkill) throw new Error('Nothing to replace');
    const src = keptSkill;
    keptSkill = null;
    return { name: importSkill(src, arkSkills, true).name };
  });
  handle('skills:remove', async (name) => {
    if (typeof name !== 'string') throw new Error('Bad skill name');
    await shell.trashItem(arkSkillDir(name, arkSkills));
  });
  handle('openrouter:configured', () => openrouter.configured());
  handle('openrouter:connect', (key) => openrouter.connect(key));
  handle('openrouter:disconnect', () => openrouter.disconnect());
  handle('openrouter:models', () => openrouter.models());
  handle('engines:status', async () => [
    ...await engineStatus(readEngines(userData)),
    { id: 'openrouter', installed: openrouter.configured(), manual: true },
  ]);
  handle('engines:codex-models', () => codexModels());
  handle('engines:save', (c) => writeEngines(userData, mergeEngines(readEngines(userData), validateEngines(c))));

  handle('chat:pick-folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  // Chats this window started: a reload (Ctrl+R) drops the renderer's state, so they would be orphans.
  const chats = new Map<string, string>();
  // A new page in the main frame, once beforeunload has let it go: `did-start-loading` fired before that, so a reload
  // cancelled at the unsaved-changes dialog still killed every terminal and chat under the page that stayed.
  win.webContents.on('did-start-navigation', (e) => {
    if (!e.isMainFrame || e.isSameDocument) return;
    for (const id of chats.keys()) {
      try {
        runner.stop(id);
      } catch (err) {
        console.error('stop on reload failed', err);
      }
    }
    chats.clear();
    watcher.closeAll();
    terms?.killAll(); // the page that showed them is gone
    views.destroyAll();
  });
  handle('chat:start', async (id, dir, mode, openRouterModel) => {
    if (openRouterModel !== undefined && !isOpenRouterChatModel(openRouterModel)) throw new Error('Invalid OpenRouter chat model.');
    const folder = openRouterModel ? '' : projectDir(dir);
    const started = await runner.start(agentId(id), folder, mode === undefined ? 'full' : permissionMode(mode), openRouterModel);
    // Keep ownership for cleanup, but never grant a remote chat a file root.
    chats.set(started.chatId, started.engine === 'openrouter' ? '' : folder);
    return started;
  });
  handle('chat:read-file', (id, rel) => readChatFile(chats, chatId(id), rel));
  handle('chat:send', (id, text) => runner.send(chatId(id), messageText(text)));
  handle('chat:stop', (id) => {
    const cid = chatId(id);
    chats.delete(cid);
    return runner.stop(cid);
  });

  handle('projects:list', () => store.projects());
  handle('projects:add', (dir) => store.addProject(projectDir(dir)));
  handle('projects:remove', (id) => conductor.removeProject(uuid(id, 'project')));
  handle('projects:git-init', async (id) => {
    const pid = uuid(id, 'project');
    const p = store.projects().find((x) => x.id === pid);
    if (!p) throw new Error('Unknown project');
    if (!(await run('git', ['-C', p.dir, 'init'])).ok) throw new Error('git init failed');
    return store.setGit(pid);
  });

  handle('threads:list', () => store.threads());
  handle('threads:remove', async (id) => {
    const t = threadOf(id);
    await discardThreadWorktree(projectFolder(t.projectId), t, wtDeps); // refuses uncommitted work; never commits or pushes
    await conductor.remove(t.id, (path) => shell.trashItem(path));
  });
  handle('threads:open', (id) => {
    const tid = uuid(id, 'thread');
    const thread = store.get(tid);
    if (!thread) throw new Error('Unknown thread');
    return { thread, messages: store.messages(tid) };
  });
  // A message may be only files: an empty text is then fine.
  const textOrFiles = (text: unknown, files: Upload[]) => (files.length > 0 && text === '' ? '' : messageText(text));
  handle('threads:create', (projectId, text, files, mode) => {
    const f = uploads(files);
    return conductor.create(uuid(projectId, 'project'), textOrFiles(text, f), f, mode === undefined ? 'full' : permissionMode(mode));
  });
  handle('threads:set-permission-mode', (id, mode) => conductor.setPermissionMode(uuid(id, 'thread'), permissionMode(mode)));
  handle('threads:set-agent-permission-mode', (id, agent, mode) =>
    conductor.setAgentPermissionMode(uuid(id, 'thread'), agentId(agent), mode === null ? null : permissionMode(mode)));
  handle('threads:send', (id, text, files) => {
    const f = uploads(files);
    conductor.send(uuid(id, 'thread'), textOrFiles(text, f), f);
  });
  handle('threads:attachment', (id, file) => {
    const k = typeof file === 'string' ? kindOf(file) : undefined;
    if (k?.kind !== 'image') throw new Error('Unknown attachment');
    return { mime: k.mime, data: store.readFile(uuid(id, 'thread'), file as string).toString('base64') };
  });
  handle('threads:approve-team', (id, ids) => conductor.approveTeam(uuid(id, 'thread'), agentIds(ids)));
  handle('threads:react', (id, n, emoji) => conductor.react(uuid(id, 'thread'), seq(n), reaction(emoji)));
  handle('threads:start-developer', (id, maxUsd) => conductor.startDeveloper(uuid(id, 'thread'), maxUsd));
  handle('threads:execution', (id, action, requirementId) => conductor.execution(uuid(id, 'thread'), action, requirementId));
  handle('threads:answer', (id, n, allow) => conductor.answer(uuid(id, 'thread'), seq(n), bool(allow)));
  handle('threads:pause', (id) => conductor.pause(uuid(id, 'thread')));
  // The choice (engine, model, effort) is checked by the conductor against the card's own list.
  handle('threads:continue-after-limit', (id, n, choice, prompt) => conductor.continueAfterLimit(uuid(id, 'thread'), seq(n), choice, messageText(prompt)));
  handle('threads:wait-for-limit', (id, n) => conductor.waitForLimit(uuid(id, 'thread'), seq(n)));
  // The path comes from the card Ark wrote, never from the renderer.
  handle('threads:open-limit-notes', async (id, n) => {
    const err = await shell.openPath(conductor.limitFile(uuid(id, 'thread'), seq(n)));
    if (err) throw new Error(err);
  });
  handle('threads:get-activity', (id) => conductor.activity(uuid(id, 'thread')));
  handle('threads:save-task', (id, taskId, task) => conductor.saveTask(uuid(id, 'thread'), taskId === null ? null : uuid(taskId, 'task'), task));
  handle('threads:remove-task', (id, taskId) => conductor.removeTask(uuid(id, 'thread'), uuid(taskId, 'task')));

  // Files: the renderer names a root and a rel path; the folder and every path check are decided here.
  const dirOf = (r: unknown) => rootDir(rootRef(r), store);
  const kind = (v: unknown) => {
    if (v !== 'file' && v !== 'dir') throw new Error('Invalid kind');
    return v;
  };
  handle('files:list', (r, rel) => {
    const dir = dirOf(r);
    const path = normRel(rel);
    return markIgnored(dir, path, listDir(dir, path));
  });
  handle('files:read', (r, rel) => readText(dirOf(r), normRel(rel)));
  handle('files:stat', (r, rel) => statFile(dirOf(r), normRel(rel)));
  handle('files:write', (r, rel, text, base, bom) => {
    if (typeof text !== 'string' || text.length > 50_000_000) throw new Error('Invalid text');
    if (base !== null && (typeof base !== 'number' || !Number.isFinite(base))) throw new Error('Invalid version');
    return writeText(dirOf(r), normEntry(rel), text, base, bool(bom));
  });
  handle('files:create', (r, rel, k) => createEntry(dirOf(r), normEntry(rel), kind(k)));
  handle('files:rename', (r, from, to) => renameEntry(dirOf(r), normEntry(from), normEntry(to)));
  handle('files:remove', (r, rel) => trashEntry(dirOf(r), normEntry(rel), (abs) => shell.trashItem(abs)));
  handle('files:reveal', (r, rel) => shell.showItemInFolder(resolveInside(dirOf(r), normRel(rel))));
  const watcher = new RootWatcher((key, rels) => {
    if (!win.isDestroyed()) win.webContents.send('files:changed', key, rels);
  });
  handle('files:watch', (r) => {
    const ref = rootRef(r);
    watcher.watch(rootKey(ref), rootDir(ref, store));
  });
  handle('files:unwatch', (r) => watcher.unwatch(rootKey(rootRef(r))));
  app.on('before-quit', () => watcher.closeAll());

  // Git: the same roots as files; the write actions wait for a running thread (see gitRoot).
  const gitDir = (r: unknown, write = false) => gitRoot(rootRef(r), store, write);
  handle('git:status', (r) => git.status(gitDir(r)));
  handle('git:show', (r, rel, side) => {
    const dir = gitDir(r);
    if (side !== 'head' && side !== 'index') throw new Error('Invalid side');
    return git.show(dir, normEntry(rel), side);
  });
  handle('git:stage', async (r, rels) => {
    const dir = gitDir(r, true);
    await git.stage(dir, normRels(rels));
    return git.status(dir);
  });
  handle('git:unstage', async (r, rels) => {
    const dir = gitDir(r, true);
    await git.unstage(dir, normRels(rels));
    return git.status(dir);
  });
  handle('git:discard', async (r, rels) => {
    const dir = gitDir(r, true);
    await git.discard(dir, normRels(rels), (abs) => shell.trashItem(abs));
    return git.status(dir);
  });
  handle('git:commit', async (r, message, all) => {
    const dir = gitDir(r, true);
    if (typeof message !== 'string' || message.length > 100_000) throw new Error('Invalid message');
    await git.commit(dir, message, bool(all));
    return git.status(dir);
  });
  handle('git:merge-abort', async (r) => {
    const dir = gitDir(r, true);
    await git.mergeAbort(dir);
    return git.status(dir);
  });

  // Branches and sync: a switch, create, delete or sync on a thread's worktree waits for a running thread too.
  handle('git:branches', (r) => git.branches(gitDir(r)));
  handle('git:switch', async (r, name, track) => {
    const dir = gitDir(r, true);
    await git.switchBranch(dir, branchArg(name), bool(track));
    return git.status(dir);
  });
  handle('git:create-branch', async (r, name) => {
    const dir = gitDir(r, true);
    await git.createBranch(dir, branchArg(name));
    return git.status(dir);
  });
  handle('git:delete-branch', async (r, name, force) => {
    const dir = gitDir(r, true);
    const result = await git.deleteBranch(dir, branchArg(name), bool(force));
    return { status: await git.status(dir), unmerged: result === 'unmerged' };
  });
  for (const [channel, sync] of [['git:fetch', git.fetch], ['git:pull', git.pull], ['git:push', git.push]] as const) {
    handle(channel, async (r) => {
      const dir = gitDir(r, true);
      await sync(dir);
      return git.status(dir);
    });
  }

  // Worktrees and thread merge: named by project or thread id; main finds the folder and checks every path.
  const projectFolder = (id: unknown) => rootDir({ kind: 'project', id: uuid(id, 'project') }, store);
  const threadOf = (id: unknown) => {
    const t = store.get(uuid(id, 'thread'));
    if (!t) throw new Error('Unknown thread');
    return t;
  };
  const wtDeps: WorktreeDeps = { threads: () => store.threads(), watcher, removed: (tid) => conductor.worktreeRemoved(tid) };
  handle('git:worktrees', (id) => worktreeRows(projectFolder(id), wtDeps));
  handle('git:remove-worktree', (id, path) => {
    const dir = projectFolder(id);
    return removeWorktree(dir, pathArg(path), wtDeps);
  });
  handle('git:prune-worktrees', (id) => pruneWorktrees(projectFolder(id), wtDeps));
  // A thread's final Git actions: each one the user's explicit request, on a finished thread, checked against the state
  // the user saw (stamp) inside the folders' queues. No hooks, no prompts, never forced (services/git/repo.ts).
  handle('git:thread-state', (id) => {
    const t = threadOf(id);
    return t.build && !t.build.removed ? git.threadGit(projectFolder(t.projectId), t.build.worktree, t.build.branch) : null;
  });
  const finalOf = (id: unknown) => {
    const t = threadOf(id);
    return { ...checkFinalAction(t), dir: projectFolder(t.projectId) };
  };
  handle('git:commit-thread', async (id, stamp, message) => {
    const f = finalOf(id);
    if (typeof message !== 'string' || !message.trim() || message.length > 10_000) throw new Error('Write a commit message');
    await git.commitThread(f.dir, f.worktree, f.branch, stampArg(stamp), message);
    return git.threadGit(f.dir, f.worktree, f.branch);
  });
  handle('git:merge-thread', async (id, into, stamp) => {
    const f = finalOf(id);
    const merged = (await git.mergeThread(f.dir, f.worktree, f.branch, branchArg(into), stampArg(stamp))) === 'merged';
    return { merged, status: await git.status(f.dir) }; // the project's status: a conflict is resolved there
  });
  handle('git:push-thread', async (id, stamp) => {
    const f = finalOf(id);
    await git.pushThread(f.dir, f.worktree, f.branch, stampArg(stamp));
    return git.threadGit(f.dir, f.worktree, f.branch);
  });

  // Terminals: node-pty loads on the first one, so a broken native module is an error in the panel, not a dead app.
  let shellList: Promise<Shell[]> | undefined; // PATH doesn't change under a running app
  const shellsNow = () => (shellList ??= listShells());
  let terms: Terminals | undefined;
  const termId = (v: unknown) => uuid(v, 'terminal');
  handle('terminal:shells', async (): Promise<ShellOption[]> => (await shellsNow()).map(({ id, name }) => ({ id, name })));
  handle('terminal:create', async (r, shellId, cols, rows) => {
    const cwd = dirOf(r);
    const shell = (await shellsNow()).find((s) => s.id === shellId);
    if (!shell) throw new Error('Unknown shell');
    const [c, w] = [termSize(cols), termSize(rows)];
    return (await termsReady()).create(shell, cwd, c, w);
  });
  let loading: Promise<Terminals> | undefined; // one service even when two terminals open at once
  const termsReady = () =>
    (loading ??= import('node-pty').then(
      (pty) =>
        (terms = new Terminals((file, args, opts) => pty.spawn(file, args, opts), {
          data: (id, chunk) => !win.isDestroyed() && win.webContents.send('terminal:data', id, chunk),
          exit: (id, code) => !win.isDestroyed() && win.webContents.send('terminal:exit', id, code),
        })),
    ));
  const live = () => {
    if (!terms) throw new Error('Unknown terminal');
    return terms;
  };
  handle('terminal:write', (id, data) => live().write(termId(id), termData(data)));
  handle('terminal:resize', (id, cols, rows) => live().resize(termId(id), termSize(cols), termSize(rows)));
  handle('terminal:kill', (id) => terms?.kill(termId(id)));
  app.on('before-quit', () => terms?.killAll());

  // Browser: one locked-down view per project, named by project id; the page in it never reaches these handlers.
  const views = new BrowserViews({
    win,
    send: (c, id, p) => !win.isDestroyed() && win.webContents.send(c, id, p),
    openExternal: (u) => void shell.openExternal(u).catch((err) => console.error('openExternal failed', err)),
  });
  const pid = (v: unknown) => uuid(v, 'project');
  handle('browser:open', (id) => views.open(pid(id)));
  handle('browser:close', (id) => views.close(pid(id)));
  handle('browser:navigate', (id, url) => {
    const p = pid(id);
    if (typeof url !== 'string' || url.length > 2048) throw new Error('Invalid address');
    views.navigate(p, url); // refuses anything but a local address
  });
  handle('browser:back', (id) => views.back(pid(id)));
  handle('browser:forward', (id) => views.forward(pid(id)));
  handle('browser:reload', (id) => views.reload(pid(id)));
  handle('browser:layout', (id, bounds) => {
    const p = pid(id);
    const b = cleanBounds(bounds);
    if (b === undefined) throw new Error('Invalid bounds');
    views.layout(p, b);
  });
  handle('browser:capture', (id) => views.capture(pid(id)));
  handle('browser:pick', (id, captureId, rect) => views.pick(pid(id), captureId, rect)); // ID and rect checked against this capture
  handle('browser:open-blocked', (id) => views.openBlocked(pid(id)));

  usage.onChanged((s) => {
    if (!win.isDestroyed()) win.webContents.send('usage:changed', s);
  });
  runner.onEvent((id, e) => {
    if (!win.isDestroyed()) win.webContents.send('chat:event', id, e);
  });
}
