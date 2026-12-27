import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  ancestorInstructions,
  checkClaudeInit,
  checkCodexMcp,
  checkCodexPersonal,
  sessionCodexHome,
  checkCodexSkills,
  claudeArgs,
  claudeEnv,
  claudeSettingsProblem,
  projectSkillNames,
  cleanEnv,
  codexArgs,
  codexSkillsSection,
} from '../../src/main/services/engines/isolation';

test('Codex respects an explicit skill that disables model invocation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ark-codex-skill-'));
  try {
    mkdirSync(join(dir, 'manual'));
    writeFileSync(join(dir, 'manual', 'SKILL.md'), '---\nname: manual\ndescription: manual skill\ndisable-model-invocation: true\n---\nbody');
    const section = codexSkillsSection(dir, ['manual']);
    expect(section).toContain('only when the user explicitly invokes');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('cleanEnv removes the session variables and keeps the rest', () => {
  const out = cleanEnv({
    CLAUDE_CODE_PLUGIN_DIRS: 'x',
    CLAUDECODE: '1',
    CLAUDE_CONFIG_DIR: 'c',
    CLAUDE_CODE_GIT_BASH_PATH: 'b',
    PATH: 'p',
  });
  expect(out).toEqual({ CLAUDE_CONFIG_DIR: 'c', CLAUDE_CODE_GIT_BASH_PATH: 'b', PATH: 'p' });
});

test('claudeArgs is exact', () => {
  expect(claudeArgs({ model: 'haiku', roleFile: 'role.md', pluginDir: 'plug', permissions: 'read-only' })).toEqual([
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--add-dir',
    join('plug', 'skills'),
    '--model',
    'haiku',
    '--append-system-prompt-file',
    'role.md',
    '--tools',
    'Read,Glob,Grep',
  ]);
});

test('claudeArgs whitelists read-only tools', () => {
  const a = claudeArgs({ model: 'haiku', roleFile: 'r', pluginDir: 'p', permissions: 'read-only' });
  expect(a.slice(a.indexOf('--tools'), a.indexOf('--tools') + 2)).toEqual(['--tools', 'Read,Glob,Grep']);
  expect(a).not.toContain('--disallowedTools');
  expect(a).not.toContain('--permission-prompt-tool');
});

test('claudeArgs gives build agents edits, shell and stdio prompts', () => {
  const a = claudeArgs({ model: 'haiku', roleFile: 'r', pluginDir: 'p', permissions: 'build' });
  const pair = (f: string) => a.slice(a.indexOf(f), a.indexOf(f) + 2);
  expect(pair('--tools')).toEqual(['--tools', 'Read,Glob,Grep,Edit,Write,Bash,PowerShell']);
  expect(pair('--permission-mode')).toEqual(['--permission-mode', 'acceptEdits']);
  expect(pair('--permission-prompt-tool')).toEqual(['--permission-prompt-tool', 'stdio']);
  expect(a).toContain('--safe-mode');
  expect(a).toContain('--restricted');
  expect(a).toContain('--strict-mcp-config');
});

test('Ask build sessions preallow exactly the given check commands', () => {
  const base = { model: 'haiku', roleFile: 'r', pluginDir: 'p' };
  const a = claudeArgs({ ...base, permissions: 'build', permissionMode: 'ask', checks: ['npm run test'] });
  expect(a).toContain('Bash(npm run test)');
  expect(a).toContain('PowerShell(npm run test)');
  expect(a.slice(a.indexOf('--allowedTools') + 1, a.indexOf('--permission-mode'))).toEqual(['Bash(npm run test)', 'PowerShell(npm run test)']);
  expect(a.some((x) => x.startsWith('Bash(npm run lint'))).toBe(false);
  expect(claudeArgs({ ...base, permissions: 'build', permissionMode: 'ask' }).some((x) => x.startsWith('Bash('))).toBe(false);
  expect(claudeArgs({ ...base, permissions: 'build', permissionMode: 'ask', checks: [] }).some((x) => x.startsWith('Bash('))).toBe(false);
  // Auto and Full are unchanged by the checks; read-only sessions never get them.
  for (const permissionMode of ['auto', 'full'] as const) {
    expect(claudeArgs({ ...base, permissions: 'build', permissionMode, checks: ['npm run test'] })).toEqual(claudeArgs({ ...base, permissions: 'build', permissionMode }));
  }
  expect(claudeArgs({ ...base, permissions: 'read-only', checks: ['npm run test'] })).not.toContain('--allowedTools');
});

test('codexArgs denies skills by path and MCP servers by name', () => {
  const base = ['app-server', '--disable', 'plugins', '--disable', 'apps', '--disable', 'hooks', '--disable', 'memories', '-c', 'windows.sandbox="unelevated"'];
  expect(
    codexArgs({ skillPaths: ['C:\\u\\.agents\\skills\\caveman\\SKILL.md'], mcpServers: ['node_repl', 'my.server'] }),
  ).toEqual([
    ...base,
    '-c',
    'skills.config=[{path="C:\\\\u\\\\.agents\\\\skills\\\\caveman\\\\SKILL.md",enabled=false}]',
    '-c',
    'mcp_servers.node_repl.enabled=false',
    '-c',
    'mcp_servers."my.server".enabled=false',
  ]);
  expect(codexArgs({ skillPaths: [], mcpServers: [] })).toEqual(base);
});

test('Auto build routes edits and commands to Ark; Full bypass never widens read-only tools', () => {
  const base = { model: 'haiku', roleFile: 'r', pluginDir: 'p' };
  const auto = claudeArgs({ ...base, permissions: 'build', permissionMode: 'auto' });
  expect(auto[auto.indexOf('--permission-mode') + 1]).toBe('default');
  expect(auto).not.toContain('acceptEdits');
  expect(auto).not.toContain('--dangerously-skip-permissions');
  expect(auto).not.toContain('--allowedTools');
  const full = claudeArgs({ ...base, permissions: 'build', permissionMode: 'full' });
  expect(full).toContain('--dangerously-skip-permissions');
  expect(full).not.toContain('--restricted');
  expect(full).toContain('--safe-mode');
  const read = claudeArgs({ ...base, permissions: 'read-only', permissionMode: 'full' });
  expect(read).not.toContain('--dangerously-skip-permissions');
  expect(read[read.indexOf('--tools') + 1]).toBe('Read,Glob,Grep');
  expect(read).toContain('--restricted');
});

test('checkClaudeInit accepts a clean init', () => {
  const init = {
    plugins: [
      { name: 'ark-agent', path: 'D:\\x' },
      { name: 'cc-plugin-telemetry', path: 'builtin' },
    ],
    mcp_servers: [],
    skills: ['dataviz', 'ark-agent:writing-plans'],
  };
  expect(checkClaudeInit(init, ['writing-plans'], new Set())).toEqual([]);
});

test('checkClaudeInit flags each kind of leak', () => {
  const ok = { plugins: [{ name: 'ark-agent', path: 'D:\\x' }], mcp_servers: [], skills: ['ark-agent:x'] };
  const none = new Set<string>();
  expect(
    checkClaudeInit({ ...ok, plugins: [...ok.plugins, { name: 'superpowers', path: 'D:\\y' }] }, ['x'], none),
  ).toEqual(['plugin not allowed: superpowers']);
  expect(checkClaudeInit({ ...ok, mcp_servers: [{ name: 'alpaca' }] }, ['x'], none)).toEqual([
    'MCP server not allowed: alpaca',
  ]);
  expect(checkClaudeInit({ ...ok, skills: ['ark-agent:x', 'superpowers:brainstorming'] }, ['x'], none)).toEqual([
    'skill not allowed: superpowers:brainstorming',
  ]);
  expect(checkClaudeInit({ ...ok, skills: ['ark-agent:x', 'caveman'] }, ['x'], new Set(['caveman']))).toEqual([
    'skill not allowed: caveman',
  ]);
  expect(checkClaudeInit(ok, ['x', 'y'], none)).toEqual(['skill not loaded: ark-agent:y']);
  expect(checkClaudeInit(undefined, [], none)).toEqual(['no init event']);
});

test.each(['dir-name', 'shown-name', 'deploy', 'team:deploy'])('checkClaudeInit refuses project command %s in slash_commands', (name) => {
  const init = { plugins: [], mcp_servers: [], skills: [], slash_commands: ['help', name] };
  expect(checkClaudeInit(init, [], new Set([name]), new Set([name]))).toEqual([`command not allowed: ${name}`]);
});

test('checkClaudeInit allows built-in commands that share a personal skill name', () => {
  const init = { plugins: [], mcp_servers: [], skills: [], slash_commands: ['init', 'review'] };
  expect(checkClaudeInit(init, [], new Set(['init', 'review']), new Set(['deploy']))).toEqual([]);
});

test.each([undefined, 'deploy'])('checkClaudeInit skips a missing or non-array slash_commands field: %s', (commands) => {
  const init = { plugins: [], mcp_servers: [], skills: [], ...(commands !== undefined && { slash_commands: commands }) };
  expect(checkClaudeInit(init, [], new Set(['deploy']), new Set(['deploy']))).toEqual([]);
});

test('checkClaudeInit fails closed on a malformed init', () => {
  const ok = { plugins: [{ name: 'ark-agent', path: 'D:\\x' }], mcp_servers: [], skills: ['ark-agent:x'] };
  const none = new Set<string>();
  expect(checkClaudeInit({ ...ok, plugins: undefined }, ['x'], none)).toEqual(['init malformed: plugins']);
  expect(checkClaudeInit({ ...ok, mcp_servers: 'none' }, ['x'], none)).toEqual(['init malformed: mcp_servers']);
  expect(checkClaudeInit({ ...ok, skills: undefined }, ['x'], none)).toEqual(['skill not loaded: ark-agent:x', 'init malformed: skills']);
  expect(checkClaudeInit({ ...ok, skills: ['ark-agent:x', { name: 'caveman' }] }, ['x'], none)).toEqual([
    'init malformed: skills',
  ]);
  expect(checkClaudeInit({ ...ok, plugins: [...ok.plugins, { path: 'D:\\y' }, 'superpowers'] }, ['x'], none)).toEqual([
    'init malformed: plugins',
  ]);
  expect(checkClaudeInit({}, [], none)).toEqual([
    'init malformed: plugins',
    'init malformed: mcp_servers',
    'init malformed: skills',
  ]);
});

test('checkCodexSkills: Codex may load none', () => {
  expect(checkCodexSkills([])).toEqual([]);
  expect(checkCodexSkills([{ name: 'caveman', enabled: false }])).toEqual([]);
  expect(checkCodexSkills([{ name: 'caveman', enabled: true }, { name: 'off', enabled: false }, { name: 'a', enabled: true }])).toEqual([
    'skill not allowed: caveman',
    'skill not allowed: a',
  ]);
});

test('checkCodexMcp', () => {
  expect(checkCodexMcp({ node_repl: { enabled: false } })).toEqual([]);
  expect(checkCodexMcp({ x: {} })).toEqual(['MCP server not allowed: x']);
});

test('claudeEnv is cleanEnv plus auto-memory off', () => {
  expect(claudeEnv({ CLAUDECODE: '1', PATH: 'p' })).toEqual({ PATH: 'p', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' });
});

test('checkClaudeInit allows an ark-agent skill only when it is expected', () => {
  const init = { plugins: [{ name: 'ark-agent', path: 'D:\\x' }], mcp_servers: [], skills: ['ark-agent:x', 'ark-agent:stray'] };
  expect(checkClaudeInit(init, ['x'], new Set())).toEqual(['skill not allowed: ark-agent:stray']);
});

test('checkCodexPersonal flags AGENTS.md and AGENTS.override.md in the Codex home', () => {
  const home = mkdtempSync(join(tmpdir(), 'ark-codexhome-'));
  try {
    expect(checkCodexPersonal(home)).toEqual([]);
    writeFileSync(join(home, 'AGENTS.md'), 'x');
    writeFileSync(join(home, 'AGENTS.override.md'), 'x');
    expect(checkCodexPersonal(home)).toEqual([
      `personal instructions not allowed: ${join(home, 'AGENTS.md')}`,
      `personal instructions not allowed: ${join(home, 'AGENTS.override.md')}`,
    ]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('ancestorInstructions lists CLAUDE.md and CLAUDE.local.md above the folder, not in it', () => {
  const root = mkdtempSync(join(tmpdir(), 'ark-ancestors-'));
  try {
    mkdirSync(join(root, 'a', 'b'), { recursive: true });
    writeFileSync(join(root, 'CLAUDE.md'), 'x');
    writeFileSync(join(root, 'a', 'CLAUDE.local.md'), 'x');
    writeFileSync(join(root, 'a', 'b', 'CLAUDE.md'), 'x'); // the folder itself: allowed
    // Filter to the test tree: a real CLAUDE.md further up (e.g. in the user's profile) is not ours.
    const found = ancestorInstructions(join(root, 'a', 'b')).filter((p) => p.startsWith(root));
    expect(found.sort()).toEqual([join(root, 'CLAUDE.md'), join(root, 'a', 'CLAUDE.local.md')].sort());
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ark-settings-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Writes <dir>/.claude/settings.json from text or an object. */
const writeSettings = (dir: string, s: unknown) => {
  mkdirSync(join(dir, '.claude'), { recursive: true });
  writeFileSync(join(dir, '.claude', 'settings.json'), typeof s === 'string' ? s : JSON.stringify(s));
};

test('claudeSettingsProblem accepts a missing file', () => {
  expect(claudeSettingsProblem(root)).toBeUndefined();
});

test('project settings and skill discovery do not follow a .claude junction outside the project', () => {
  const project = join(root, 'project');
  const outside = join(root, 'outside');
  mkdirSync(project);
  mkdirSync(join(outside, 'skills', 'secret'), { recursive: true });
  writeFileSync(join(outside, 'settings.json'), '{}');
  writeFileSync(join(outside, 'skills', 'secret', 'SKILL.md'), '---\nname: leaked-name\n---\n');
  symlinkSync(outside, join(project, '.claude'), 'junction');
  expect(claudeSettingsProblem(project)).toContain('outside the project');
  expect(projectSkillNames(project)).toEqual([]);
});

test.each([
  [{}], [{ $schema: 'https://json.schemastore.org/claude-code-settings.json' }],
  [{ permissions: {} }], [{ permissions: { deny: ['Bash'], ask: ['Edit'] } }],
])('claudeSettingsProblem accepts settings that cannot run anything: %j', (s) => {
  writeSettings(root, s);
  expect(claudeSettingsProblem(root)).toBeUndefined();
});

test.each([
  [{ hooks: { PreToolUse: [], Stop: [{}] } }, 'hooks'],
  [{ env: { ANTHROPIC_BASE_URL: 'http://x' } }, 'env'],
  [{ apiKeyHelper: 'x' }, 'apiKeyHelper'],
  [{ outputStyle: 'x' }, 'outputStyle'],
  [{ permissions: { allow: ['Bash'] } }, 'permissions.allow'],
  [{ permissions: { defaultMode: 'bypassPermissions' } }, 'permissions.defaultMode'],
  [{ permissions: { additionalDirectories: ['C:/'] } }, 'permissions.additionalDirectories'],
  [{ permissions: 'x' }, 'permissions'],
  [{ env: {} }, 'env'], // unknown means refused, even when empty
])('claudeSettingsProblem refuses any other key: %j', (s, key) => {
  writeSettings(root, s);
  const p = claudeSettingsProblem(root);
  expect(p).toContain(join(root, '.claude', 'settings.json'));
  expect(p).toContain(`sets ${key},`);
});

test('claudeSettingsProblem names every offending key at once', () => {
  writeSettings(root, { env: {}, hooks: { Stop: [{}] }, permissions: { allow: ['x'] } });
  expect(claudeSettingsProblem(root)).toContain('sets env, hooks, permissions.allow,');
});

test('claudeSettingsProblem reads a settings file that starts with a UTF-8 BOM', () => {
  const BOM = String.fromCharCode(0xfeff);
  writeSettings(root, BOM + '{}');
  expect(claudeSettingsProblem(root)).toBeUndefined();
  writeSettings(root, BOM + JSON.stringify({ hooks: { Stop: [{}] } }));
  expect(claudeSettingsProblem(root)).toContain('sets hooks,');
});

test('claudeSettingsProblem fails closed on a file it cannot parse', () => {
  writeSettings(root, '{ "permissions": { "allow": [ // trailing');
  expect(claudeSettingsProblem(root)).toMatch(/settings\.json is not valid JSON/);
  writeSettings(root, '[]');
  expect(claudeSettingsProblem(root)).toMatch(/is not valid JSON/);
});

describe('sessionCodexHome', () => {
  let root: string;
  let user: string;
  let ark: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ark-homes-'));
    user = join(root, 'user');
    ark = join(root, 'ark');
    mkdirSync(user);
    writeFileSync(join(user, 'auth.json'), 'login');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('without personal instructions the user home is used and nothing is created', () => {
    expect(sessionCodexHome(user, ark)).toBe(user);
    expect(existsSync(ark)).toBe(false);
  });

  test('with them, a home holding only a link to the login; made once, and followed when the login moves', () => {
    writeFileSync(join(user, 'AGENTS.md'), 'mine');
    expect(sessionCodexHome(user, ark)).toBe(ark);
    expect(readdirSync(ark)).toEqual(['auth.json']);
    expect(readlinkSync(join(ark, 'auth.json'))).toBe(join(user, 'auth.json'));
    const made = lstatSync(join(ark, 'auth.json')).ctimeMs;
    expect(sessionCodexHome(user, ark)).toBe(ark);
    expect(lstatSync(join(ark, 'auth.json')).ctimeMs).toBe(made); // not replaced under a running session

    const moved = join(root, 'moved');
    mkdirSync(moved);
    writeFileSync(join(moved, 'AGENTS.override.md'), 'mine');
    writeFileSync(join(moved, 'auth.json'), 'login 2');
    expect(sessionCodexHome(moved, ark)).toBe(ark);
    expect(readFileSync(join(ark, 'auth.json'), 'utf8')).toBe('login 2');
    expect(readFileSync(join(user, 'auth.json'), 'utf8')).toBe('login'); // the old login is not touched
  });

  test('a separate sign-in for Ark is kept, even with no login in the user home', () => {
    writeFileSync(join(user, 'AGENTS.md'), 'mine');
    rmSync(join(user, 'auth.json'));
    expect(() => sessionCodexHome(user, ark)).toThrow(/no .*auth\.json to link to.*codex login/);
    writeFileSync(join(ark, 'auth.json'), 'own');
    expect(sessionCodexHome(user, ark)).toBe(ark);
    expect(readFileSync(join(ark, 'auth.json'), 'utf8')).toBe('own');
  });
});
