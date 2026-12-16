import { HEAD } from '../../src/main/services/head-of-staff';
import { expect, test } from 'vitest';
import type { AgentDef } from '@shared/agent-file';
import { MANAGER, type RequirementInput, type ThreadMessage } from '@shared/thread';
import { BUILDER_PROTOCOL, HEAD_PROTOCOL, MEMBER_PROTOCOL, NOTES, REVIEWER_PROTOCOL, formatForAgent, parsePhases, parseReply, withProtocol } from '../../src/main/services/threads/protocol';

const block = (o: unknown) => 'Text.\n\n```ark\n' + JSON.stringify(o) + '\n```';
const requirement: RequirementInput = { id: 'csv', title: 'Export CSV', phase: 1, priority: 1, dependsOn: [], expected: 'CSV contains the requested rows', proof: 'review' };

test('no block: body only', () => expect(parseReply('hello')).toEqual({ body: 'hello' }));
test('next', () => expect(parseReply(block({ next: 'planner' }))).toEqual({ body: 'Text.', control: { kind: 'next', agent: 'planner' } }));
test('team defaults leftOut', () => expect(parseReply(block({ team: [{ agent: 'seo', reason: 'r' }] })).control)
  .toEqual({ kind: 'team', picks: [{ agent: 'seo', reason: 'r' }], leftOut: '' }));
test('ask defaults choices', () => expect(parseReply(block({ ask: 'Q?' })).control).toEqual({ kind: 'ask', question: 'Q?', choices: [] }));
test('ask trims choices', () => expect(parseReply(block({ ask: 'Q?', choices: [' a ', 'b'] })).control)
  .toEqual({ kind: 'ask', question: 'Q?', choices: ['a', 'b'] }));
test('plan', () => expect(parseReply(block({ plan: true })).control).toEqual({ kind: 'plan' }));
test('structured plans and alignments carry only planner fields', () => {
  const forged = { ...requirement, status: 'verified', evidence: { detail: 'Self-approved' } };
  expect(parseReply(block({ plan: true, requirements: [forged] })).control).toEqual({ kind: 'plan', requirements: [requirement] });
  expect(parseReply(block({ align: [forged] })).control).toEqual({ kind: 'align', requirements: [requirement] });
  expect(parseReply(block({ align: [] })).control).toEqual({ kind: 'align', requirements: [] });
  expect(parseReply(block({ plan: true, requirements: [] })).error).toMatch(/nonempty list/);
  expect(parseReply(block({ plan: true, requirements: [null] })).error).toMatch(/stable id/);
  expect(parseReply(block({ plan: true, align: [requirement] })).error).toMatch(/exactly one/);
});
test('last block wins and both are removed from the body', () => {
  const r = parseReply(block({ next: 'a' }) + '\n' + block({ next: 'b' }));
  expect(r.control).toEqual({ kind: 'next', agent: 'b' });
  expect(r.body).not.toContain('```ark');
});
test.each([
  ['```ark\nnot json\n```', 'ark block: not valid JSON'],
  ['```ark\n[1]\n```', 'ark block: not valid JSON'],
  [block({ next: 'a', ask: 'q' }), 'ark block: use exactly one of team, next, ask, plan, review, roles, git, align, delegate'],
  [block({}), 'ark block: use exactly one of team, next, ask, plan, review, roles, git, align, delegate'],
  [block({ team: [] }), 'ark block: team needs at least one pick'],
  [block({ team: [{ agent: 'a', reason: '' }] }), 'ark block: each pick needs an agent and a reason'],
  [block({ next: '' }), 'ark block: next must be an agent id'],
  [block({ ask: '' }), 'ark block: ask must be a question'],
  [block({ ask: 'q', choices: ['1', '2', '3', '4', '5'] }), 'ark block: at most 4 choices'],
  [block({ ask: 'q', choices: ['  '] }), 'ark block: choices must be 1 to 60 characters'],
  [block({ ask: 'q', choices: ['x'.repeat(61)] }), 'ark block: choices must be 1 to 60 characters'],
  [block({ plan: false }), 'ark block: plan must be true'],
])('invalid %s', (text, error) => expect(parseReply(text).error).toBe(error));
test('an invalid block is still removed from the body', () => expect(parseReply(block({ plan: 1 }))).toMatchObject({ body: 'Text.' }));

const t = { input: 1, cached: 0, output: 1 };
const m = (seq: number, rest: object) => ({ seq, at: seq, ...rest }) as ThreadMessage;
const all: ThreadMessage[] = [
  m(1, { kind: 'user', text: 'hi' }),
  m(2, { kind: 'agent', agent: 'planner', text: 'p', model: 'x', tokens: t }),
  m(3, { kind: 'agent', agent: MANAGER, text: 'm', model: 'x', tokens: t }),
  m(4, { kind: 'reaction', target: 2, emoji: '👍' }),
  m(5, { kind: 'note', text: 'n' }),
];
const names = { planner: 'Planner', [MANAGER]: 'Project manager' };

test('formatForAgent skips own messages and labels the rest', () => {
  expect(formatForAgent(all.slice(0), all, names, MANAGER)).toBe('[User] hi\n\n[Planner] p\n\n[User reacted 👍 to Planner: "p"]\n\n[Ark] n');
});
test('formatForAgent shows an ask and cuts long reaction quotes', () => {
  const long = 'y'.repeat(100);
  const msgs = [
    m(1, { kind: 'agent', agent: 'planner', text: long, model: 'x', tokens: t, control: { kind: 'ask', question: 'Q?', choices: [] } }),
    m(2, { kind: 'reaction', target: 1, emoji: '👎' }),
  ];
  expect(formatForAgent(msgs, msgs, names, MANAGER))
    .toBe(`[Planner] ${long}\n(asked the user: Q?)\n\n[User reacted 👎 to Planner: "${'y'.repeat(80)}…"]`);
});

const agent = (id: string): AgentDef => ({ id, name: id, description: 'd', engine: { kind: 'auto' }, tier: 'light', skills: [], permissions: 'read-only', prompt: 'Base.' });
const ASK = '\n\nSession policy: Ask for approval. The user confirms the team and starts the build after the plan.';
test('routine questions require an explicit boolean and only autonomous prompts offer them', () => {
  expect(parseReply(block({ ask: 'Which pattern?', routine: true })).control).toMatchObject({ kind: 'ask', routine: true });
  expect(parseReply(block({ ask: 'Confirm?', routine: 'yes' })).error).toMatch(/boolean/);
  expect(withProtocol(agent('planner')).prompt).not.toContain('"routine":true');
  for (const mode of ['auto', 'full'] as const) {
    expect(withProtocol(agent('planner'), 'member', mode).prompt).toContain('Choose routine technical details yourself');
  }
});

test('withProtocol appends the manager protocol only to the manager', () => {
  expect(withProtocol(agent(MANAGER), 'head').prompt).toBe('Base.\n\n' + HEAD_PROTOCOL + ASK);
  expect(withProtocol(agent('planner')).prompt).toBe('Base.\n\n' + MEMBER_PROTOCOL + ASK);
  expect(withProtocol(agent('planner'), 'member', 'auto').prompt).toContain('Permission mode: auto.');
});
test('NOTES', () => {
  expect(NOTES.budget).toContain('20 agent turns');
  expect(NOTES.roster([{ id: 'a', name: 'A' }])).toBe('Team: a (A).');
});

test('formatForAgent names an image and pastes a text file in', () => {
  const attachments = [
    { name: 'shot.png', file: 'a-shot.png', kind: 'image' as const, mime: 'image/png', size: 2 },
    { name: 'notes.md', file: 'b-notes.md', kind: 'text' as const, mime: 'text/plain', size: 7 },
    { name: 'gone.txt', file: 'c-gone.txt', kind: 'text' as const, mime: 'text/plain', size: 1 },
  ];
  const m: ThreadMessage = { seq: 1, at: 1, kind: 'user', text: 'look', attachments };
  const read = (a: { file: string }) => (a.file === 'b-notes.md' ? '# Hello' : undefined);
  expect(formatForAgent([m], [m], {}, MANAGER, read)).toBe(
    '[User] look\n(attached image: shot.png)\n--- notes.md ---\n# Hello\n--- end of notes.md ---\n(attached file gone.txt could not be read)',
  );
});

test('parsePhases finds Phase, Fase and dash headings', () => {
  const md = '# Plan\nintro\n## Phase 1: Setup\na\n## Fase 2 - API\nb\n## Notes\nc';
  expect(parsePhases(md)).toEqual([
    { title: 'Setup', text: '## Phase 1: Setup\na' },
    { title: 'API', text: '## Fase 2 - API\nb\n## Notes\nc' },
  ]);
  expect(parsePhases('## Phase 1 \u2014 API')[0].title).toBe('API');
});
test('parsePhases counts only headings at the level of the first phase: numbered sub-headings stay in their phase', () => {
  const md = '# Plan\n## Phase 1: Setup\n### Step 1: init\nx\n### Task 2: config\ny\n## Phase 2: API\n### Step 1: routes\nz';
  expect(parsePhases(md)).toEqual([
    { title: 'Setup', text: '## Phase 1: Setup\n### Step 1: init\nx\n### Task 2: config\ny' },
    { title: 'API', text: '## Phase 2: API\n### Step 1: routes\nz' },
  ]);
  expect(parsePhases('### Phase 1: A\na\n### Phase 2: B\nb').map((p) => p.title)).toEqual(['A', 'B']);
});
test('parsePhases ignores a numbered sub-heading before the first phase', () => {
  const md = '# Plan\n### Step 1: read the code\nx\n## Phase 1: Setup\na\n## Phase 2: API\nb';
  expect(parsePhases(md).map((p) => p.title)).toEqual(['Setup', 'API']);
});
test('parsePhases is empty for a plan without numbered headings', () => expect(parsePhases('# Plan\n## Setup\nx')).toEqual([]));
test('parsePhases reads a [minor] or [major] size before or after the builder, and strips both from the title', () => {
  const md = '## Phase 1: Copy (@pen) [minor]\na\n## Phase 2: Auth [Major] (@rune)\nb\n## Phase 3: API\nc\n## Phase 4: Odd [huge]\nd';
  expect(parsePhases(md).map(({ title, builder, size }) => ({ title, builder, size }))).toEqual([
    { title: 'Copy', builder: 'pen', size: 'minor' },
    { title: 'Auth', builder: 'rune', size: 'major' },
    { title: 'API', builder: undefined, size: undefined },
    { title: 'Odd [huge]', builder: undefined, size: undefined },
  ]);
});
test('the planner and the Head of Staff are told how to size phases', () => {
  expect(MEMBER_PROTOCOL).toContain('" [minor]"');
  expect(HEAD_PROTOCOL).toContain('" [major]"');
});
test('the build summary carries the quality lines when there are any', () => {
  const base = { branch: 'b', phases: [], tokens: [], windows: [] };
  expect(NOTES.summary({ ...base, quality: ['Total: 1K tokens'] })).toContain('Quality per token');
  expect(NOTES.summary(base)).not.toContain('Quality per token');
});
test('parseReply reads a review pass and a review with findings', () => {
  expect(parseReply(block({ review: 'pass' })).control).toEqual({ kind: 'review', pass: true, findings: [] });
  expect(parseReply(block({ review: 'changes', findings: ['null check'] })).control).toEqual({ kind: 'review', pass: false, findings: ['null check'] });
});
test('independent evidence can accompany a verdict with findings', () => {
  const verified = [{ id: 'csv', detail: 'Fixture contains three rows and only two survive filtering.' }];
  const control = parseReply(block({ review: 'changes', findings: ['Empty export has wrong header'], verified })).control;
  expect(control).toEqual({ kind: 'review', pass: false, findings: ['Empty export has wrong header'], verified });
  expect(parseReply(block({ review: 'pass', verified: [{ id: 'csv', detail: ' ' }] })).error).toMatch(/characters of evidence/);
  expect(parseReply(block({ review: 'pass', verified: [...verified, ...verified] })).error).toMatch(/duplicate verified/);
  const messages = [m(1, { kind: 'agent', agent: 'planner', text: 'reviewed', control })];
  expect(formatForAgent(messages, messages, names, MANAGER)).toContain(`- csv: ${verified[0].detail}`);
});
test('build delegation identifies the team member, purpose and requirements', () => {
  const delegate = { agent: 'reviewer', mode: 'consult', task: 'Trace where the filter is applied', requirements: ['csv'] };
  expect(parseReply(block({ delegate })).control).toEqual({ kind: 'delegate', ...delegate });
  expect(parseReply(block({ delegate: { ...delegate, mode: 'notify' } })).control).toMatchObject({ kind: 'delegate', mode: 'notify' });
  expect(parseReply(block({ delegate: { ...delegate, mode: 'work' } })).error).toMatch(/consult or notify/);
  expect(parseReply(block({ delegate: { ...delegate, requirements: ['csv', 'csv'] } })).error).toMatch(/distinct requirement ids/);
});
test('next carries a level, and a bad level is an error', () => {
  expect(parseReply(block({ next: 'planner', level: 'heavy' })).control).toEqual({ kind: 'next', agent: 'planner', level: 'heavy' });
  expect(parseReply(block({ next: 'planner' })).control).toEqual({ kind: 'next', agent: 'planner' });
  expect(parseReply(block({ next: 'planner', level: 'max' })).error).toBe('ark block: level must be light, standard or heavy');
});
test.each([
  [{ review: 'changes', findings: [] }],
  [{ review: 'changes' }],
  [{ review: 'changes', findings: Array(21).fill('a') }],
  [{ review: 'changes', findings: [''] }],
  [{ review: 'changes', findings: ['x'.repeat(2001)] }],
  [{ review: 'maybe' }],
])('parseReply rejects bad review %j', (o) => expect(parseReply(block(o)).error).toMatch(/1 to 20 findings/));
test('withProtocol selects the prompt by role', () => {
  expect(withProtocol(agent('developer'), 'builder').prompt).toBe('Base.\n\n' + BUILDER_PROTOCOL + ASK);
  expect(withProtocol(agent('code-reviewer'), 'reviewer').prompt).toBe('Base.\n\n' + REVIEWER_PROTOCOL + ASK);
  expect(withProtocol(agent(MANAGER), 'head').prompt).toBe('Base.\n\n' + HEAD_PROTOCOL + ASK);
  expect(withProtocol(agent('developer'), 'member').prompt).toBe('Base.\n\n' + MEMBER_PROTOCOL + ASK);
});
test("formatForAgent shows a reviewer's findings", () => {
  const r = (control: object) => [m(1, { kind: 'agent', agent: 'planner', text: 'r', model: 'x', tokens: t, control })];
  const fail = r({ kind: 'review', pass: false, findings: ['a', 'b'] });
  const pass = r({ kind: 'review', pass: true, findings: [] });
  expect(formatForAgent(fail, fail, names, MANAGER)).toBe('[Planner] r\n(findings:\n- a\n- b)');
  expect(formatForAgent(pass, pass, names, MANAGER)).toBe('[Planner] r\n(review: pass)');
});
test('NOTES.review cuts a long diff and points to the worktree', () => {
  const n = NOTES.review({ kind: 'code', phase: 'P', diff: 'x'.repeat(100_001), worktree: 'W' });
  expect(n).toContain('x'.repeat(100_000));
  expect(n).not.toContain('x'.repeat(100_001));
  expect(n).toContain('read the changed files in W');
  expect(NOTES.review({ kind: 'security', phase: 'P', diff: '', worktree: 'W' })).toContain('(no changes in this phase)');
});
test('NOTES.develop carries the setup hints and the exact check commands', () => {
  const o = { plan: 'plan.md', index: 1, total: 3, phase: 'PHASE TEXT', done: ['Setup done'], branch: 'ark/x', worktree: 'W', setup: [], checks: [] };
  const n = NOTES.develop(o);
  expect(n).toContain('phase 2/3');
  for (const s of ['plan.md', 'PHASE TEXT', 'Setup done', 'ark/x', 'no project checks available']) expect(n).toContain(s);
  expect(n).not.toContain('run its tests yourself');
  expect(n).not.toContain('npm ci');
  const full = NOTES.develop({ ...o, setup: ['node_modules is missing: run npm ci first.'], checks: ['test', 'npm --prefix web run lint', 'python -m pytest -q'] });
  expect(full).toContain('npm ci first');
  expect(full).toContain('npm run test, npm --prefix web run lint, python -m pytest -q');
  const denied = NOTES.develop({ ...o, checks: ['test'], denied: true });
  expect(denied).toContain(NOTES.developDenied);
  expect(denied).not.toContain('Ark runs these checks');
  expect(denied).not.toContain('Run them yourself first');
  const deniedWithoutChecks = NOTES.develop({ ...o, denied: true, setup: ['Run npm ci.'], requirements: [requirement] });
  expect(deniedWithoutChecks).toContain(NOTES.developDenied);
  expect(deniedWithoutChecks).toContain(requirement.expected);
  expect(deniedWithoutChecks).not.toContain('Run npm ci');
  expect(deniedWithoutChecks).not.toContain('run its tests yourself');
});
test('NOTES.checksFailed, blocked and summary carry their data', () => {
  const failed = NOTES.checksFailed([{ script: 'lint', ok: false, tail: 'BOOM' }, { script: 'test', ok: true, tail: 'FINE' }]);
  expect(failed).toContain('lint');
  expect(failed).toContain('BOOM');
  expect(failed).not.toContain('FINE');
  expect(NOTES.blocked({ phase: 'P', points: ['one', 'two'] })).toContain('- one\n- two');
  const s = NOTES.summary({ branch: 'ark/x', phases: [{ title: 'Setup', notes: 2, commit: 'abc' }], tokens: ['Dev: 10'], windows: [] });
  for (const x of ['ark/x', 'Setup', 'abc', 'Dev: 10']) expect(s).toContain(x);
});

test('the summary lists the window movement', () => {
  const o = { branch: 'ark/x', phases: [], tokens: [] };
  expect(NOTES.summary({ ...o, windows: ['Claude 5h 41% → 44%'] })).toContain('Usage windows (including your other sessions):\n- Claude 5h 41% → 44%');
  expect(NOTES.summary({ ...o, windows: [] })).not.toContain('Usage windows');
});

test('a team block carries the difficulty and the roles', () => {
  const c = parseReply(block({ team: [{ agent: 'dev', reason: 'r' }], difficulty: 'easy', builders: ['dev'], codeReview: 'rev' })).control;
  expect(c).toEqual({ kind: 'team', picks: [{ agent: 'dev', reason: 'r' }], leftOut: '', difficulty: 'easy', roles: { builders: ['dev'], codeReview: 'rev' } });
  expect(parseReply(block({ team: [{ agent: 'dev', reason: 'r' }] })).control).toEqual({ kind: 'team', picks: [{ agent: 'dev', reason: 'r' }], leftOut: '' });
  expect(parseReply(block({ team: [{ agent: 'dev', reason: 'r' }], difficulty: 'medium' })).error).toBe('ark block: difficulty must be easy or hard');
  expect(parseReply(block({ team: [{ agent: 'dev', reason: 'r' }], builders: 'dev' })).error).toBe('ark block: builders must be a list of agent ids');
});

test('a roles block changes roles', () => {
  expect(parseReply(block({ roles: { builders: ['dev', 'ui'] } })).control).toEqual({ kind: 'roles', roles: { builders: ['dev', 'ui'] } });
  expect(parseReply(block({ roles: {} })).error).toBe('ark block: roles needs planner, builders, codeReview or securityReview');
  expect(parseReply(block({ roles: { builders: ['dev'] }, next: 'dev' })).error).toMatch(/use exactly one/);
});

test('a phase heading may name its builder', () => {
  const phases = parsePhases('## Phase 1: API (@backend_dev)\na\n## Phase 2: UI\nb');
  expect(phases).toEqual([
    { title: 'API', text: '## Phase 1: API (@backend_dev)\na', builder: 'backend_dev' },
    { title: 'UI', text: '## Phase 2: UI\nb' },
  ]);
});

test('the protocol follows the job, not the id', () => {
  const a: AgentDef = { id: 'forge', name: 'Forge', description: '', engine: { kind: 'auto' }, tier: 'standard', skills: [], permissions: 'build', prompt: 'ROLE' };
  expect(withProtocol(a, 'builder').prompt).toContain(BUILDER_PROTOCOL);
  expect(withProtocol(a, 'reviewer').prompt).toContain(REVIEWER_PROTOCOL);
  expect(withProtocol(a).prompt).toContain(MEMBER_PROTOCOL);
  expect(withProtocol(a, 'head').prompt).toContain(HEAD_PROTOCOL);
});

test('no protocol text names the removed built-ins', () => {
  for (const text of [HEAD_PROTOCOL, MEMBER_PROTOCOL, BUILDER_PROTOCOL, REVIEWER_PROTOCOL, withProtocol({ ...HEAD }, 'head', 'auto').prompt]) {
    expect(text).not.toMatch(/project manager of this thread|Ark's developer/i);
  }
  expect(HEAD_PROTOCOL).toContain('"difficulty":"easy"|"hard"');
  expect(HEAD_PROTOCOL).toContain('a project manager agent');
});

test('every role is told to write plainly, name blockers with evidence and escalate to the right person', () => {
  for (const text of [HEAD_PROTOCOL, MEMBER_PROTOCOL, BUILDER_PROTOCOL, REVIEWER_PROTOCOL]) {
    expect(text).toContain('## How to write');
    expect(text).toMatch(/blocker/i);
    expect(text).toMatch(/evidence/i);
    expect(text).toContain('Never say you ran, checked or applied something you did not.');
  }
  expect(MEMBER_PROTOCOL).toContain('read the project but cannot change files or run commands'); // planning stays read-only
  expect(MEMBER_PROTOCOL).toMatch(/Head of Staff/);
  expect(REVIEWER_PROTOCOL).toContain('End your reply with exactly one Ark block');
});

test('a session handoff and a floor handoff are actionable', () => {
  expect(NOTES.handoff).toMatch(/decided.*why/i);
  expect(NOTES.handoff).toMatch(/blockers.*evidence/i);
  expect(NOTES.handoff).toMatch(/next step/i);
  expect(NOTES.handedOff('planner')).toBe('planner gave you the floor: answer what they asked above. Say what you found, with evidence, and any blocker plainly.');
  expect(NOTES.relayLimit).toContain('Head of Staff');
});

test('NOTES.review gives a fresh reviewer the user requirements and the builder report, bounded', () => {
  const n = NOTES.review({ kind: 'code', phase: 'P', diff: 'D', worktree: 'W', requests: ['Build a page', 'Use blue'], outcome: 'Built it; tests pass.' });
  expect(n).toContain("The user's requests, oldest first:\n- Build a page\n- Use blue");
  expect(n).toContain("The builder's report:\nBuilt it; tests pass.");
  expect(n.indexOf('Build a page')).toBeLessThan(n.indexOf('Diff:'));
  const long = NOTES.review({ kind: 'code', phase: 'P', diff: 'D', worktree: 'W', requests: ['r'.repeat(5000)], outcome: 'o'.repeat(9000) });
  expect(long).toContain('r'.repeat(2000) + ' [cut]');
  expect(long).not.toContain('r'.repeat(2001));
  expect(long).toContain('o'.repeat(4000) + ' [cut]');
  expect(long).not.toContain('o'.repeat(4001));
  expect(NOTES.review({ kind: 'code', phase: 'P', diff: 'D', worktree: 'W' })).not.toContain("The user's requests");
});
test('role prompts describe required proof, steering and permitted skill alternatives', () => {
  for (const prompt of [MEMBER_PROTOCOL, HEAD_PROTOCOL, NOTES.easyPlan, NOTES.autoBudget]) {
    expect(prompt).toContain('"plan":true,"requirements"');
    expect(prompt).toContain('successful build check on the final revision');
  }
  expect(BUILDER_PROTOCOL).toContain('an already permitted alternative');
  expect(BUILDER_PROTOCOL).toContain('a fenced code block tagged ark containing this JSON object: {"delegate":');
  expect(REVIEWER_PROTOCOL).toContain('independently observed evidence');
  expect(NOTES.review({ kind: 'code', phase: 'P', diff: 'D', worktree: 'W', requirements: [requirement], denied: true })).toContain(NOTES.developDenied);
  const alignment = NOTES.align({ requirements: [requirement], request: 'Keep filtered rows only.', phaseCount: 2 });
  expect(alignment).toContain('"align":[');
  expect(alignment).toContain('Keep the ids');
  expect(alignment).toContain('phase indexes from 1 to 2');
  expect(alignment).toContain('Keep filtered rows only.');
});

test('a finished build cannot be built on again while its worktree has unrelated changes', () => {
  const n = NOTES.worktreeDirty(['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts']);
  expect(n).toBe("The worktree has changes that are not part of this build (a.ts, b.ts, c.ts, d.ts, e.ts and 1 more). Commit or discard them in Git first, so Ark's automatic commits hold only the build's work.");
});

test('thread roles are runtime context and are not serialized', () => {
  const a = withProtocol(agent('developer'), 'builder');
  expect(a.threadRole).toBe('builder');
  expect(withProtocol(agent('planner')).threadRole).toBe('member');
});

test('git proposal accepts only fixed actions', () => {
  expect(parseReply(block({ git: 'merge' })).control).toEqual({ kind: 'git', action: 'merge' });
  expect(parseReply(block({ git: 'push; rm' })).error).toBeTruthy();
});

test('board edits ride beside one control or stand alone, and a bad edit is an error', () => {
  const board = [{ set: 'abcd1234', status: 'done' }];
  expect(parseReply(block({ next: 'planner', board }))).toEqual({ body: 'Text.', control: { kind: 'next', agent: 'planner' }, board });
  expect(parseReply(block({ board }))).toEqual({ body: 'Text.', board });
  expect(parseReply(block({ next: 'planner', ask: 'Q?', board })).error).toContain('exactly one');
  expect(parseReply(block({ board: [{ add: 'x', status: 'later' }] })).error).toContain('status');
  expect(parseReply(block({ next: 'planner', board: [{ remove: 'abcd1234' }] })).error).toContain('add or set');
});
