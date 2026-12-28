import type { ActivityAction, ThreadActivity } from './activity';
import type { AgentDef, EngineId, EngineSetting, LocalEngine, Tier } from './agent-file';
import type { PromptBrief } from './agent-draft';
import type { AgentTeams } from './agent-teams';
import type { ImageInput, Upload } from './attachments';
import type { BrowserCapture, BrowserKey, BrowserState, Picked, Rect } from './browser';
import type { DirListing, ReadResult, RootRef, WriteResult } from './files';
import type { GitBranches, GitStatus, ShowResult, ThreadGit, WorktreeRow } from './git';
import type { ShellId, ShellOption } from './terminal';
import type { Project, Reaction, TaskInput, Thread, ThreadMessage, ThreadUpdate } from './thread';
import type { PermissionMode } from './permissions';

// Common model shared by main, preload and renderer.
// Times: resetsAt is epoch SECONDS; lastSeen/updatedAt are epoch MILLISECONDS.

export type AgentId = 'claude' | 'codex' | 'opencode';

/** A usage window, identified by its duration (300 = 5-hour, 10080 = weekly), never by position. */
export type UsageWindow = { usedPct: number; resetsAt: number; minutes: number };

export type Account = {
  loggedIn: boolean;
  method: 'subscription' | 'apiKey' | 'unknown';
  email?: string;
  plan?: string;
};

export type AgentStatus = {
  id: AgentId;
  installed: boolean;
  version?: string;
  path?: string;
  account?: Account;
  fiveHour?: UsageWindow;
  weekly?: UsageWindow;
  updatedAt?: number;
};

export type Session = {
  id: string;
  agent: AgentId;
  project: string;
  cwd: string;
  model?: string;
  contextUsed?: number;
  contextSize?: number;
  contextPct?: number;
  tokens?: number;
  costUsd?: number;
  lastSeen: number;
};

export type UsageState = { agents: AgentStatus[]; sessions: Session[] };

export type StatuslineStatus = 'connected' | 'disconnected' | 'bypassed';

export type SkillSource = 'ark' | 'claude-user' | 'claude-plugin' | 'agents-user' | 'codex-user' | 'codex-system';

export type CatalogList = { agents: AgentDef[]; invalid: { file: string; error: string }[] };
export type ImportableAgent = { path: string; name: string; source: string }; // source: 'Claude Code' or the plugin name
export type TeamInfo = { id: string; name: string; description: string; count: number; present: number; agents: { id: string; name: string; description: string; present: boolean }[] };

export type SkillInfo = { name: string; source: SkillSource; description: string };
export type HeadSettings = { skills: string[]; engine: EngineSetting; lock: boolean };

export type EngineInfo = { id: EngineId; installed: boolean; path?: string; version?: string; manual: boolean };
export type EnginesConfig = { claude?: { path?: string }; codex?: { path?: string; tiers?: Partial<Record<Tier, string>> } };

export type ChatStarted = { chatId: string; engine: EngineId; model: string; rerouted?: true; skillWarnings?: string[] };

export type ViewMode = 'compact' | 'detailed';
export type ThemeMode = 'system' | 'light' | 'dark';
/** What a long thread session does at its threshold: write a handoff and restart fresh, or compact itself and go on. */
export type ContextMode = 'handoff' | 'compact';

export type HistoryDay = {
  day: string;
  agent: AgentId;
  peakFiveHourPct?: number;
  weeklyEndPct?: number;
  sessions: { id: string; project: string; peakContextPct: number }[];
};

/** The only API the sandboxed renderer can reach (exposed by the preload as window.ark). */
export interface ArkApi {
  openrouter: {
    configured(): Promise<boolean>;
    connect(key: string): Promise<void>;
    disconnect(): Promise<void>;
    models(): Promise<import('./openrouter').OpenRouterModelInfo[]>;
  };
  window: {
    onConfirmUnload(cb: () => void): () => void;
    confirmUnloadResult(answer: boolean): void;
  };
  usage: {
    get(): Promise<UsageState>;
    refresh(): Promise<UsageState>;
    onChanged(cb: (s: UsageState) => void): () => void;
  };
  history: { get(): Promise<HistoryDay[]> };
  statusline: {
    status(): Promise<StatuslineStatus>;
    connect(): Promise<StatuslineStatus>;
    disconnect(): Promise<StatuslineStatus>;
  };
  settings: { getTheme(): Promise<ThemeMode>; setTheme(t: ThemeMode): Promise<void>; titleBar(light: boolean): Promise<void>; getView(): Promise<ViewMode>; setView(v: ViewMode): Promise<void>; getHandoffThresholds(): Promise<Record<LocalEngine, number>>; setHandoffThreshold(engine: LocalEngine, percent: number): Promise<void>; getContextMode(): Promise<ContextMode>; setContextMode(m: ContextMode): Promise<void> };
  catalog: {
    list(): Promise<CatalogList>;
    teams(): Promise<TeamInfo[]>;
    addTeam(id: string): Promise<{ added: string[]; skipped: string[] }>;
    updateTeam(id: string): Promise<{ updated: string[] }>;
    template(teamId: string, agentId: string): Promise<AgentDef>;
    agentTeams(): Promise<AgentTeams>;
    saveAgentTeams(t: AgentTeams): Promise<AgentTeams>;
    save(a: AgentDef, image?: ImageInput | null): Promise<void>;
    pickImage(): Promise<ImageInput | null>;
    image(id: string): Promise<ImageInput | null>;
    remove(id: string): Promise<void>;
    importable(): Promise<ImportableAgent[]>;
    import(path: string): Promise<AgentDef>;
    draft(description: string): Promise<AgentDef>;
    /** Writes the system prompt from the agent's fields, or improves the one it already has. */
    writePrompt(brief: PromptBrief): Promise<string>;
  };
  head: { get(): Promise<AgentDef>; save(s: HeadSettings): Promise<void> };
  skills: {
    list(): Promise<SkillInfo[]>;
    /** Main opens a folder dialog. 'exists' means a skill of that name is already imported: call replace() to overwrite it. */
    import(): Promise<{ status: 'imported' | 'exists' | 'cancelled'; name?: string }>;
    replace(): Promise<{ name: string }>;
    remove(name: string): Promise<void>;
  };
  engines: { status(): Promise<EngineInfo[]>; codexModels(): Promise<string[]>; save(c: EnginesConfig): Promise<void> };
  chat: {
    pickFolder(): Promise<string | null>;
    start(agentId: string, projectDir: string | null, mode?: PermissionMode, openRouterModel?: string): Promise<ChatStarted>;
    send(chatId: string, text: string): Promise<void>;
    readFile(chatId: string, rel: string): Promise<import('./files').ReadResult>;
    stop(chatId: string): Promise<void>;
    onEvent(cb: (chatId: string, e: ChatEvent) => void): () => void;
  };
  projects: {
    list(): Promise<Project[]>;
    add(dir: string): Promise<Project>;
    remove(id: string): Promise<void>;
    gitInit(id: string): Promise<Project>;
  };
  threads: {
    list(): Promise<Thread[]>;
    remove(id: string): Promise<void>;
    open(id: string): Promise<{ thread: Thread; messages: ThreadMessage[] }>;
    create(projectId: string, text: string, files?: Upload[], mode?: PermissionMode): Promise<Thread>;
    setPermissionMode(id: string, mode: PermissionMode): Promise<void>;
    setAgentPermissionMode(id: string, agent: string, mode: PermissionMode | null): Promise<void>;
    send(id: string, text: string, files?: Upload[]): Promise<void>;
    /** An image attached to a message of the thread, as base64. */
    attachment(id: string, file: string): Promise<ImageInput>;
    approveTeam(id: string, agentIds: string[]): Promise<void>;
    react(id: string, seq: number, emoji: Reaction): Promise<void>;
    startDeveloper(id: string, maxUsd?: number): Promise<void>;
    execution(id: string, action: 'confirm' | 'extend' | 'resume' | 'cancel' | 'remove-cost-limit', requirementId?: string): Promise<void>;
    /** Allows or denies a pending approval card. */
    answer(id: string, seq: number, allow: boolean): Promise<void>;
    pause(id: string): Promise<void>;
    continueAfterLimit(id: string, seq: number, choice: import('./limit').LimitChoice, prompt: string): Promise<void>;
    waitForLimit(id: string, seq: number): Promise<void>;
    openLimitNotes(id: string, seq: number): Promise<void>;
    saveTask(id: string, taskId: string | null, task: TaskInput): Promise<void>;
    removeTask(id: string, taskId: string): Promise<void>;
    onUpdate(cb: (u: ThreadUpdate) => void): () => void;
    /** What the speaking agent is doing now; undefined when no agent is working. */
    activity(id: string): Promise<ThreadActivity | undefined>;
    onActivity(cb: (threadId: string, a: ThreadActivity | undefined) => void): () => void;
  };
  /** A project folder or a thread worktree; paths are '/'-separated and relative to it. */
  files: {
    list(root: RootRef, rel: string): Promise<DirListing>;
    read(root: RootRef, rel: string): Promise<ReadResult>;
    stat(root: RootRef, rel: string): Promise<{ mtimeMs: number } | null>;
    /** Refused with { conflict: true } when the file changed since `base`; a null base overwrites. */
    write(root: RootRef, rel: string, text: string, base: number | null, bom: boolean): Promise<WriteResult>;
    create(root: RootRef, rel: string, kind: 'file' | 'dir'): Promise<void>;
    rename(root: RootRef, from: string, to: string): Promise<void>;
    /** Moves to the Recycle Bin. */
    remove(root: RootRef, rel: string): Promise<void>;
    reveal(root: RootRef, rel: string): Promise<void>;
    watch(root: RootRef): Promise<void>;
    unwatch(root: RootRef): Promise<void>;
    /** `key` is rootKey(root); `rels` null means anything may have changed. */
    onChanged(cb: (key: string, rels: string[] | null) => void): () => void;
  };
  /**
   * Git on a root's folder, which must be a repository's top folder. Every action returns the fresh status. An empty
   * `rels` means all. Write actions are refused while the root's thread is running.
   */
  git: {
    status(root: RootRef): Promise<GitStatus>;
    show(root: RootRef, rel: string, side: 'head' | 'index'): Promise<ShowResult>;
    stage(root: RootRef, rels: string[]): Promise<GitStatus>;
    unstage(root: RootRef, rels: string[]): Promise<GitStatus>;
    /** Restores tracked files; untracked ones go to the Recycle Bin. */
    discard(root: RootRef, rels: string[]): Promise<GitStatus>;
    /** `all` stages everything first. */
    commit(root: RootRef, message: string, all: boolean): Promise<GitStatus>;
    mergeAbort(root: RootRef): Promise<GitStatus>;
    branches(root: RootRef): Promise<GitBranches>;
    /** `track` creates a local branch for a remote-only one (a name from `branches().remote`). */
    switchBranch(root: RootRef, name: string, track: boolean): Promise<GitStatus>;
    createBranch(root: RootRef, name: string): Promise<GitStatus>;
    /** An unmerged branch is kept (`unmerged: true`) until `force`. */
    deleteBranch(root: RootRef, name: string, force: boolean): Promise<{ status: GitStatus; unmerged: boolean }>;
    fetch(root: RootRef): Promise<GitStatus>;
    pull(root: RootRef): Promise<GitStatus>;
    push(root: RootRef): Promise<GitStatus>;
    /** A project's worktrees (the main one first), each marked with the thread that owns it. */
    worktrees(projectId: string): Promise<WorktreeRow[]>;
    /** `path` is one of `worktrees()`; a thread's worktree goes only once the thread is done. The branch stays. */
    removeWorktree(projectId: string, path: string): Promise<WorktreeRow[]>;
    pruneWorktrees(projectId: string): Promise<WorktreeRow[]>;
    /** The thread branch's state: what is left to commit, merge and push. Null without a build or once its worktree is removed. */
    threadState(threadId: string): Promise<ThreadGit | null>;
    /**
     * The final actions, each on the user's request and only on a finished thread. `stamp` is the ThreadGit the user saw:
     * main refuses when the state changed since. Commit and push return the new state.
     */
    commitThread(threadId: string, stamp: string, message: string): Promise<ThreadGit>;
    /** Merges into `into`, which must be the branch the project has checked out; `merged: false` leaves a conflict in the project. */
    mergeThread(threadId: string, into: string, stamp: string): Promise<{ merged: boolean; status: GitStatus }>;
    /** Pushes to the upstream, or to origin the first time; never forced. */
    pushThread(threadId: string, stamp: string): Promise<ThreadGit>;
  };
  /** The user's shells in the bottom panel; output and exits arrive by terminal id. */
  terminal: {
    shells(): Promise<ShellOption[]>;
    /** Starts a shell in the root's folder; returns the terminal id. */
    create(root: RootRef, shell: ShellId, cols: number, rows: number): Promise<string>;
    write(id: string, data: string): Promise<void>;
    resize(id: string, cols: number, rows: number): Promise<void>;
    kill(id: string): Promise<void>;
    onData(cb: (id: string, chunk: string) => void): () => void;
    onExit(cb: (id: string, code: number) => void): () => void;
  };
  /** One view per project showing the local dev server; rects are CSS px of Ark's page. */
  browser: {
    open(projectId: string): Promise<BrowserState>;
    close(projectId: string): Promise<void>;
    /** Refuses anything but a local address. */
    navigate(projectId: string, url: string): Promise<void>;
    back(projectId: string): Promise<void>;
    forward(projectId: string): Promise<void>;
    reload(projectId: string): Promise<void>;
    /** Where the view goes; null hides it. */
    layout(projectId: string, bounds: Rect | null): Promise<void>;
    /** PNG data URL with its address and size, kept in main for `pick`. */
    capture(projectId: string): Promise<BrowserCapture>;
    /** A crop of this capture and the element under it. Refuses a replaced capture. */
    pick(projectId: string, captureId: number, rect: Rect): Promise<Picked>;
    /** Opens the last blocked non-local page in the user's browser. */
    openBlocked(projectId: string): Promise<void>;
    onState(cb: (projectId: string, s: BrowserState) => void): () => void;
    onKey(cb: (projectId: string, k: BrowserKey) => void): () => void;
  };
}

export type TokenCount = { input: number; cached: number; output: number; costUsd?: number };

/**
 * What one finished agent turn returns to its caller. tokens is the turn's total use (for display);
 * contextUsed is how full the context was at the turn's last request (for the handoff), absent when the engine's tokens.input already is that.
 */
export type TurnResult = { text: string; model: string; tokens: TokenCount; contextWindow?: number; contextUsed?: number };

/** What an engine session tells the chat: an answer, the end of a turn, or a failure. */
export type ChatEvent =
  | { type: 'message'; text: string }
  | { type: 'turn'; model: string; tokens: TokenCount; contextWindow?: number; contextUsed?: number }
  | { type: 'approval'; id: string; tool: string; detail: string; request?: import('./permissions').ApprovalRequest }
  | { type: 'activity'; action: ActivityAction } // transient: what the engine is doing, a category only
  | { type: 'limits'; engine: LocalEngine; windows: UsageWindow[] }
  | { type: 'error'; kind: 'isolation' | 'engine' | 'exit'; detail: string }
  // the account's 5-hour or weekly window refused the turn; window is the one that did, when the engine said
  | { type: 'error'; kind: 'limit'; engine: EngineId; detail: string; window?: UsageWindow };
