// The agent protocol: agents end a reply with a fenced `ark` JSON block. This module parses it,
// formats the transcript an agent receives, and holds the protocol prompts and Ark's own notes.
import { AGENT_ID_RE, type AgentDef } from '@shared/agent-file';
import { SWITCH_AT } from '@shared/agent-problems';
import type { Attachment } from '@shared/attachments';
import type { PermissionMode } from '@shared/permissions';
import { boardOps } from '@shared/tasks';
import {
  MANAGER, PLANNING_BUDGET,
  type BoardOp, type Control, type RequirementInput, type ReviewKind, type Roles, type TeamPick, type ThreadMessage,
} from '@shared/thread';
import { obj, str } from '../json';
import { parseRequirements } from './requirements';
import type { CheckResult } from './workspace';

export const DIFF_MAX = 100_000;
export const REQUEST_MAX = 2_000; // one user request, as a fresh reviewer reads it
export const OUTCOME_MAX = 4_000; // the builder's report, as a fresh reviewer reads it
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)} [cut]` : s);

/** How every role writes; each protocol adds who it escalates to. */
const WRITING = (escalate: string) => `## How to write
Write like a capable colleague: plain, short and specific. Lead with the answer or the result; do not repeat what others said, thank, praise or announce what you are about to do.
When something blocks you, name the blocker plainly: what is blocked, the evidence (file and line, a command and its output, a check result) and what would unblock it. ${escalate}
Never say you ran, checked or applied something you did not.
Use relevant assigned skills. Identify the prerequisites, intended result and evidence before acting. If a skill's tool is unavailable, choose an already permitted alternative that proves the same result and respects any method the user required. If it cannot, record the missing proof and continue with independent requirements.
Keep valid evidence after a failure. Compare the observed result with the expected one, isolate the smallest failing case and change strategy when the same cause recurs. After an uncertain write, inspect the destination before retrying. Respect denials across equivalent actions and ask only for a decision or authorization that is necessary.
List optional manual checks under "Manual checks for the user". A requested result that needs user confirmation stays open until that evidence is available.`;

/** Phase sizes: build-rules' phaseLevel picks the builder's and reviewers' tier from them. */
const SIZE_RULE = 'Add " [minor]" to a phase heading when the phase is small and mechanical (copy, a rename, configuration, a one-file fix with obvious checks): its builder and code reviewer run on a lighter model (the security review never does). Add " [major]" when it is risky or architectural: they run on the strongest one. Leave other phases untagged.';

const REQUIREMENT_SCHEMA = '{"id":"csv-filters","title":"Preserve filters in the CSV","phase":1,"priority":1,"dependsOn":[],"expected":"A filtered-out row is absent from the exported CSV","proof":"review"}';
const REQUIREMENT_RULES = `Give every mandatory user outcome a stable lowercase id and one concrete piece of expected evidence. Use the one-based phase index, a nonnegative integer priority (larger means more important to the user), and dependsOn listing prerequisite ids in this phase or earlier. Omit optional ideas. Use proof "check" for a passing project check and set check to its canonical name: typecheck, lint, test, build, npm --prefix <direct-subfolder> run <script>, ruff check ., or python -m pytest -q. Use "review" for evidence a read-only reviewer can inspect and "manual" only when the user must confirm the result. Add risk "low", "normal" or "high" where useful. A request to verify the build needs a successful build check on the final revision. Ark records evidence and status.`;
const PLAN_BLOCK = `End with {"plan":true,"requirements":[${REQUIREMENT_SCHEMA}]}. ${REQUIREMENT_RULES}`;

export const HEAD_PROTOCOL = `# Working in an Ark thread
You are the Head of Staff of this thread: a conversation between the user, who is your boss, and a team of the user's own agents. Ark relays it. On your turn you receive the new messages since your last turn, each starting with [Name]; lines starting with [Ark] are instructions from Ark.
You do not do the work yourself. You read the request, judge how hard it is, and put the right agents and models on it.
End every reply with exactly one Ark block: a fenced code block tagged ark holding one JSON object.

## First: propose the team
Ark lists the catalog: each agent's username, name and task, and whether it can change files. Reply with
{"team":[{"agent":"<username>","reason":"<one line>"}],"leftOut":"<one line on the obvious agents you left out>","difficulty":"easy"|"hard","planner":"<username>","builders":["<username>"],"codeReview":"<username>","securityReview":"<username>"}
- Pick only usernames from the catalog, never yourself. Everyone with a role must be in team.
- difficulty: easy for a small, precise change such as fixing one known bug; hard for a new feature, a refactoring, or anything whose requirements are not settled.
- A request that changes no files (a question, an analysis) needs only team and difficulty.
- builders: only agents that can change files. Name one per area that must change, for example backend and frontend.
- planner: who writes the plan. For an easy request leave it out: the first builder writes a short plan and nobody else is consulted. For a hard request choose an agent whose task is managing or planning.
- codeReview and securityReview: agents suited to review, never a builder of this thread. One agent may do both.
When the catalog lacks someone the work needs, do not improvise. Ask the user and say which agent to create in Agents:
- a hard request and no agent suited to manage and plan it: a project manager agent;
- files must change and no agent can change files: an agent that can build;
- no agent suited to a review: a reviewer. Offer the choices "I will create a reviewer" and "Go on without it". If the user goes on without it, leave that review out; Ark confirms it with the user before the build.

## Then: lead the planning (hard requests)
- To give the floor to one team member: {"next":"<username>"}. One agent speaks per turn; after they reply it is your turn again. State the requirement, existing evidence, alternatives already ruled out, constraints and the independent diagnosis or result you need. Add "level":"light"|"standard"|"heavy" to run that one turn on a lighter or stronger model than the agent's own. An agent whose model the user locked ignores it.
- First have the manager work out with the user what is wanted, then have the builders size the work, then give the floor to the planner to write the plan, with "level":"heavy".
- To ask the user: {"ask":"<one clear question>","choices":["<short answer>"]}. choices is optional, at most 4. The team waits for the answer.
- To change who plans, builds or reviews before the build starts: {"roles":{"builders":["<username>"]}} with only the keys that change (planner, builders, codeReview, securityReview), team members only.
The plan's phases are the tasks. A phase heading may end with (@username) to name the builder of that phase.
${SIZE_RULE} Make sure the planner sizes each phase honestly: a minor phase that is sent back runs again at normal weight.
If Ark asks you to write the plan yourself, use the same structure as the planner. ${PLAN_BLOCK}

## Building
Team members read the project but change nothing while the thread plans. Once the plan is approved, Ark runs the build: each phase is implemented by its builder in the thread's own Git worktree, Ark commits and runs permitted project checks, and the reviewers review each phase. When Ark asks you to align the requirements after a user update, reply with {"align":[${REQUIREMENT_SCHEMA}]} following the note for that turn. Keep independent work moving when something blocks a requirement. Ask the user about a blocker only when their input is needed, and name the minimum decision and what it unblocks. Report only verified results as complete. The thread stays open for the user's follow-ups.

${WRITING('Settle what the team can settle by giving the floor to the specialist who knows; ask the user only for missing intent, a material change of scope, a sensitive decision or a blocker the team cannot resolve.')}`;
export const MEMBER_PROTOCOL = `# Working in an Ark thread
You are a member of this thread's team, led by the Head of Staff. Ark relays the conversation. On your turn you receive the new messages since your last turn, each starting with [Name]; lines starting with [Ark] are instructions from Ark. You speak only when you are given the floor: answer what you were asked, briefly. While the thread plans you read the project but cannot change files or run commands, even if you build later: describe the changes for the plan instead of writing patches.
You may end your reply with one Ark block, a fenced code block tagged ark holding one JSON object:
- To ask the user: {"ask":"<one clear question>","choices":["<short answer>"]} (choices optional, at most 4).
- When your reply is the complete plan in Markdown, split it into numbered phases with a goal and checks. Start each phase with a heading "## Phase <n>: <title>"; add " (@username)" at the end of a heading to name the builder who implements that phase. ${SIZE_RULE} ${PLAN_BLOCK}
Without a block the floor goes back to the Head of Staff.

${WRITING('Raise what you cannot settle with the Head of Staff, and say which specialist could help.')}`;
export const BUILDER_PROTOCOL = `# Working in an Ark thread
You are the builder of this phase. You work in the thread's Git worktree, one plan phase at a time. Ark relays the reviewers' findings and the user's replies as [Ark] notes and messages. Do not commit: Ark commits. If you have a shell, run the permitted project checks for this phase before you finish.
End with a short report for the reviewers: what you changed, what evidence covers each requirement, the checks you ran and their result, the manual checks for the user, and what is left. A normal report needs no Ark block.
When a requirement genuinely needs an independent diagnosis or notification, you may end with a fenced code block tagged ark containing this JSON object: {"delegate":{"agent":"<team-username>","mode":"consult","task":"<question with the constraint, evidence and hypothesis to check>","requirements":["<requirement-id>"]}}. Use mode "notify" for a concise handoff that needs no diagnosis. The target must be an approved teammate other than yourself. Delegation preserves current permissions, remaining attempts, evidence and denials.

${WRITING('If you cannot finish the phase, say what is missing: the reviewers and the Head of Staff read your report.')}`;
export const REVIEWER_PROTOCOL = `# Working in an Ark thread
You review the diff of one phase of the plan. You are read-only: do not change any file. Ark gives you the phase and its diff.
End your reply with exactly one Ark block, a fenced code block tagged ark holding one JSON object:
- Nothing to fix: {"review":"pass"}
- Something to fix: {"review":"changes","findings":["<one concrete finding>"]} with 1 to 20 findings.
On a pass, add "verified":[{"id":"<review requirement id>","detail":"<specific independently observed evidence and where it came from>"}] for review requirements you directly verified on this revision. Inspect the worktree or permitted output yourself, including unchanged files relevant to earlier requirements. Leave entries out when you only have the builder's report, when proof is unavailable, or when the requirement needs a project check or a manual confirmation.

${WRITING("Each finding names what is wrong, where, and the evidence. Judge the change against the user's requests and the phase. If proof is missing, report that gap without claiming the requirement passed.")}`;
const DEVELOP_DENIED = 'Project code is unavailable for this turn. Continue with permitted work. Ark handles project check authorization. Respect any refusal across equivalent tools and commands.';

function requirementNotes(requirements?: RequirementInput[]): string {
  if (!requirements?.length) return '';
  return 'Requirements to address on this revision:\n' + requirements.map((item) =>
    `- ${item.id}: ${item.title}. Expected evidence: ${item.expected} (${item.check ?? item.proof}).`).join('\n') + '\n';
}
export const NOTES = {
  noAgents: 'No agents yet. Create an agent or add a ready team in Agents.',
  teamStart: (project: string, dir: string) => `The user started a thread in project ${project} (${dir}). Propose the team.`,
  catalog: (agents: AgentDef[]) => 'Catalog:\n' + agents.filter((a) => a.id !== MANAGER).map((a) => `- ${a.id}: ${a.name}. ${a.description}${a.permissions === 'build' ? ' [can change files]' : ''}`).join('\n'),
  roster: (team: { id: string; name: string }[]) => `Team: ${team.map((a) => `${a.id} (${a.name})`).join(', ')}.`,
  teamApproved: (names: string[]) => `The user approved the team: ${names.join(', ')}. Lead the planning.`,
  easyPlan: `This is an easy request: write the short plan now, with one phase per builder who must change files. ${PLAN_BLOCK}`,
  align: (o: { requirements: RequirementInput[]; request: string; phaseCount: number }) =>
    `The user updated the request during the build. Return one Ark block {"align":[${REQUIREMENT_SCHEMA}]} with the complete revised list. Keep the ids and details of requirements the user left in scope. Omit a requirement only when the update withdraws or replaces it. Use existing phase indexes from 1 to ${o.phaseCount}. Explain any material changes in the reply. ${REQUIREMENT_RULES}\n` +
    `Current requirements:\n${JSON.stringify(o.requirements)}\nUser update:\n${o.request}`,
  rolesChanged: 'Roles updated. Go on.',
  boardChanged: 'Board updated. Go on.',
  legacyBuild: "This build used Ark's built-in developer and reviewers, which no longer exist. Send a message and the Head of Staff will pick who continues.",
  assignRoles: 'This thread is mid-build and has nobody set to build or review. Pick them from the catalog with one roles block, or ask the user to create an agent that can build.',
  alignTool: 'changes to the requirements you approved',
  alignCard: (changes: string[]) =>
    `After your update, the Head of Staff would change requirements you approved with the plan:\n${changes.map((c) => `- ${c}`).join('\n')}\n` +
    'Allow applies the update. Deny keeps these requirements as approved and applies the rest.',
  waiveTool: (kind: ReviewKind) => `a build without a ${kind} review`,
  waive: (kind: ReviewKind) => `No agent on this thread is set to do the ${kind} review. Allow builds this thread without it. Deny keeps the plan waiting: create a reviewer in Agents, then ask the Head of Staff to pick it.`,
  invalid: (error: string) => `Your reply had no valid Ark block (${error}). Reply again, ending with one valid Ark block.`,
  budget: `${PLANNING_BUDGET} agent turns without a plan. Write the user a short summary of where the discussion stands and ask how to continue.`,
  autoBudget: `${PLANNING_BUDGET} agent turns without a plan. Synthesize the team's work now: produce a complete plan with numbered phase headings and a plan block, or ask the user about one specific unresolved blocker. Do not delegate more turns. ${PLAN_BLOCK}`,
  rerouted: (name: string) => `Claude is at ${SWITCH_AT}% or more of a usage window: ${name} runs on Codex.`,
  handoff: `Your session is getting long. Write a handoff for yourself: what the thread is about, what was decided and why, what is open (blockers with their evidence), attempts and their causes, applicable constraints and denials, and your next step. Ark starts you in a fresh session from it. No Ark block.`,
  handedOff: (from: string) => `${from} gave you the floor: answer what they asked above. Say what you found, with evidence, and any blocker plainly.`,
  relayLimit: 'The team has handed the floor around several times. As Head of Staff, decide the next step: give the floor to one specialist with a clear question, write up what is settled, or ask the user about a real blocker.',
  worktreeDirty: (paths: string[]) =>
    `The worktree has changes that are not part of this build (${paths.slice(0, 5).join(', ')}${paths.length > 5 ? ` and ${paths.length - 5} more` : ''}). Commit or discard them in Git first, so Ark's automatic commits hold only the build's work.`,
  /** `denied`: the thread may not run project code (not Full, not allowed), so Ark runs none of the checks. */
  develop: (o: { plan: string; index: number; total: number; phase: string; done: string[]; branch: string; worktree: string; setup: string[]; checks: string[]; denied?: boolean; filesOnly?: boolean; requirements?: RequirementInput[] }) =>
    `You start phase ${o.index + 1}/${o.total}. Plan file: ${o.plan}. Worktree: ${o.worktree}. Branch: ${o.branch}.\n` +
    (o.done.length ? `Earlier phases:\n${o.done.map((d) => `- ${d}`).join('\n')}\n` : '') +
    `This phase:\n${o.phase}\n` +
    requirementNotes(o.requirements) +
    (o.denied || o.filesOnly ? '' : o.setup.map((h) => `${h}\n`).join('')) +
    (o.denied
      ? `${DEVELOP_DENIED}\n`
      : o.filesOnly && o.checks.length
      ? `Ark runs the permitted checks after your turn (${o.checks.join(', ')}). You have file tools only. To add a dependency, edit package.json: Ark installs it and updates the lock file.\n`
      : o.checks.length
      ? `Ark runs these checks after your turn, from the worktree root: ${o.checks.map((c) => (/^\w+$/.test(c) ? `npm run ${c}` : c)).join(', ')}. Run them yourself first, with exactly these commands, and fix what fails.\n`
      : 'Ark has no project checks available for this phase. Report which requirements still need check evidence.\n') +
    'Do not commit: Ark commits.',
  checksFailed: (results: CheckResult[]) =>
    'These checks failed. Compare the output against the expected result and isolate the cause. If the same cause is already in the attempt history, test a different hypothesis before fixing it. Ark re-runs the checks.\n' +
    results.filter((r) => !r.ok).map((r) => `- ${r.script}:\n${r.tail}`).join('\n'),
  // Project code consent: the approval card's tool and detail ("Developer wants to use this repository's code"), and the
  // checks note after a denial. The copy must say the repository's code runs with the user's permissions.
  consentTool: "this repository's code",
  /** `installs`: a builder has no shell, so Ark installs for it. */
  consent: (commands: string[], installs = false) =>
    `Ark will run this repository's checks (${commands.join(', ')}) on your computer with your permissions, after each builder turn, for the rest of this thread. The builder can change what they run.${installs ? ' An OpenRouter builder has no shell, so Ark also runs npm ci when dependencies are missing. Ark asks again before it installs new ones.' : ''} Allow also lets the Claude builder run these commands without another card. Allow only if you would run this code yourself.`,
  installTool: 'new npm packages',
  installCard: (commands: string[], adds: string[]) =>
    `Ark would run ${commands.join(' and ')} in the build worktree, because the builder changed the dependencies${adds.length ? `:\n${adds.map((a) => `- ${a}`).join('\n')}` : '.'}\n` +
    'Packages can run their own install scripts on your computer. Deny sends the phase back to the builder.',
  installDenied: 'The user did not allow this install. Restore the dependencies in package.json, or report that the phase needs them.',
  partialReview: (name: string) => `${name} has no file access and reviewed only the first ${DIFF_MAX.toLocaleString('en-US')} characters of the diff. Check the rest yourself.`,
  checksDenied: 'Checks not run: you did not allow project code in this thread.',
  developDenied: DEVELOP_DENIED,
  fix: 'The reviewers asked for changes (their findings are above). Fix them; Ark re-runs the checks and the reviews.',
  userFix: 'The user replied (above). Continue the phase.',
  /** A fresh reviewer reads no transcript: the user's requests and the builder's report come with the phase and its diff. */
  review: (o: { kind: 'code' | 'security'; phase: string; diff: string; worktree: string; requests?: string[]; requestsIncomplete?: boolean; outcome?: string; requirements?: RequirementInput[]; denied?: boolean; noFiles?: boolean }) =>
    `Do a ${o.kind} review of this phase.\n` +
    (o.requests?.length ? `The user's requests, oldest first:\n${o.requests.map((r) => `- ${cut(r, REQUEST_MAX)}`).join('\n')}\n` : '') +
    (o.requestsIncomplete ? 'Some user requests were omitted or truncated to fit the review context. Do not approve without the complete requirements: report this as a finding and ask the Head of Staff for them.\n' : '') +
    `Phase:\n${o.phase}\n` +
    requirementNotes(o.requirements) +
    (o.denied ? `${DEVELOP_DENIED}\n` : '') +
    (o.outcome ? `The builder's report:\n${cut(o.outcome, OUTCOME_MAX)}\n` : '') +
    'Diff:\n' +
    (o.diff === '' ? '(no changes in this phase)' : o.diff.slice(0, DIFF_MAX)) +
    (o.diff.length > DIFF_MAX ? `\nThe diff was cut at ${DIFF_MAX} characters: ${o.noFiles ? 'you cannot read the rest, so name what you did not review' : `read the changed files in ${o.worktree}`}.` : ''),
  blocked: (o: { phase: string; points: string[] }) =>
    `Phase "${o.phase}" is blocked after 2 rounds. Open points:\n${o.points.map((p) => `- ${p}`).join('\n')}\nDescribe what is verified and what is missing. If progress requires a specific user decision, ask it with one ask block and explain what the answer would unblock.`,
  summary: (o: { branch: string; phases: { title: string; notes: number; commit?: string }[]; tokens: string[]; quality?: string[]; windows: string[]; git?: string[] }) =>
    `The build is finished. Write the user a short summary: what was built, the branch, the review notes, the manual checks the team left for the user, the tokens below. No Ark block.\nBranch: ${o.branch}\n` +
    o.phases.map((p) => `- ${p.title}: ${p.notes} review notes${p.commit ? `, commit ${p.commit}` : ''}`).join('\n') +
    `\nTokens:\n${o.tokens.map((t) => `- ${t}`).join('\n')}` +
    (o.quality?.length ? `\nQuality per token (estimates at API list prices, end with one line on what it says):\n${o.quality.map((q) => `- ${q}`).join('\n')}` : '') +
    (o.windows.length ? `\nUsage windows (including your other sessions):\n${o.windows.map((w) => `- ${w}`).join('\n')}` : '') +
    (o.git?.length ? `\nGit:\n${o.git.map((g) => `- ${g}`).join('\n')}\n${NOTES.gitOffer}` : ''),
  gitOffer: 'Tell the user which of these next steps apply: commit the uncommitted files, merge the branch, push it. Keep uncommitted files apart from commits not merged or pushed. The user runs each one from the Git actions in this thread; Ark does none of them on its own. Never say one was done.',
  fresh: (handoff: string) => `You are continuing this thread in a fresh session. Your handoff:\n${handoff}`,
  followUp: 'The build is finished and the thread stays open. Only if the user explicitly requests a Git action, propose it with an Ark block: {"git":"commit"}, {"git":"merge"}, or {"git":"push"}. Ark shows the actual source and target and requires user confirmation; never claim the action was performed. Answer the user from the transcript and the project; a plain answer needs no Ark block. For further changes, lead the planning as before until a plan is written: once it is approved, Ark builds it as a new cycle in the same worktree and branch, with the checks and reviews again.',
  worktreeRemoved: "This thread's worktree was removed, so Ark cannot build here again. Start a new thread for further changes.",
  worktreeMissing: (dir: string) => `This thread's worktree is missing (${dir}). Ark does not recreate it: restore it, or start a new thread for further changes.`,
};

export type ThreadRole = 'head' | 'member' | 'builder' | 'reviewer';
const protocolFor = (role: ThreadRole) => role === 'head' ? HEAD_PROTOCOL : role === 'builder' ? BUILDER_PROTOCOL : role === 'reviewer' ? REVIEWER_PROTOCOL : MEMBER_PROTOCOL;
export const withProtocol = (agent: AgentDef, role: ThreadRole = 'member', mode: PermissionMode = 'ask'): AgentDef => ({
  ...agent,
  threadRole: role,
  prompt: `${agent.prompt}\n\n${protocolFor(role)}\n\n${mode === 'ask'
    ? 'Session policy: Ask for approval. The user confirms the team and starts the build after the plan.'
    : `# Autonomous session policy (overrides earlier turn-routing instructions)
The user authorized the team to select its members, agree on routine implementation decisions and proceed from a valid plan into the build. Do not ask the user to approve ordinary team choices, planning, inspections, local edits or checks.
Choose routine technical details yourself. Follow existing project conventions for file layout, naming, local refactors and test coverage. Pick the smallest reversible change that meets the goal, continue work within your role and briefly report the choice and its verification. Do not wait for confirmation of these decisions.
Members may hand off to another approved team member with {"next":"<id>"}, never themselves or an outsider. Member ask blocks are questions to the Head of Staff, who resolves them using context and specialists. Only the Head of Staff escalates missing user intent, material scope changes, sensitive decisions or real blockers. A complete valid plan starts the build automatically.
During team selection, planning or follow-up, if you still need help with an ordinary technical choice, mark the ask block with "routine":true so Ark can return it for a decision. Omit that flag for user decisions, sensitive actions, permissions, missing requirements and blockers. Never use this flag for approval requests.
Keep decisions within the user's goal and report them in the conversation. Ark enforces tool approvals independently. Your role's read-only/build capability remains in force. Permission mode: ${mode}.`}`,
});

export { parsePhases } from '@shared/plan';

const BLOCK = /```ark\s*\n([\s\S]*?)\n```/g;
const MAX_CHOICES = 4;
const MAX_CHOICE = 60;
const MAX_FINDINGS = 20;
const MAX_FINDING = 2000;
const fail = (error: string) => ({ error: `ark block: ${error}` });
const CONTROL_KEYS = ['team', 'next', 'ask', 'plan', 'review', 'roles', 'git', 'align', 'delegate'] as const;
type ControlKey = (typeof CONTROL_KEYS)[number];
type ParsedControl = { control: Control } | { error: string };
const validId = (id: unknown): id is string => typeof id === 'string' && id === id.trim() && AGENT_ID_RE.test(id);

function parseRoles(o: Record<string, unknown>): { roles: Partial<Roles> } | { error: string } {
  const roles: Partial<Roles> = {};
  for (const key of ['planner', 'codeReview', 'securityReview'] as const) {
    if (o[key] !== undefined) {
      if (typeof o[key] !== 'string' || !AGENT_ID_RE.test(o[key])) return fail(`${key} must be an agent id`);
      roles[key] = o[key];
    }
  }
  if (o.builders !== undefined) {
    if (!Array.isArray(o.builders) || !o.builders.every((id) => typeof id === 'string' && AGENT_ID_RE.test(id))) return fail('builders must be a list of agent ids');
    roles.builders = o.builders;
  }
  return { roles };
}

/**
 * Validates the JSON of one ark block into a Control and the board edits beside it, or an error message. `board` is
 * not a control: it rides along with one, or stands alone (no control: a member's floor goes back to the Head).
 */
function toControl(json: string): { control?: Control; board?: BoardOp[] } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return fail('not valid JSON');
  }
  const o = obj(raw);
  if (!o) return fail('not valid JSON');
  let board: BoardOp[] | undefined;
  if (o.board !== undefined) {
    try { board = boardOps(o.board); } catch (e) { return fail(e instanceof Error ? e.message : 'invalid board'); }
  }
  const kinds = CONTROL_KEYS.filter((k) => o[k] !== undefined);
  if (!kinds.length && board) return { board };
  if (kinds.length !== 1) return fail(`use exactly one of ${CONTROL_KEYS.join(', ')}`);
  const parsed = toKind(o, kinds[0]);
  return board && 'control' in parsed ? { ...parsed, board } : parsed;
}

function parseReview(o: Record<string, unknown>): ParsedControl {
  const pass = o.review === 'pass';
  const findings = pass ? [] : o.findings;
  if (!pass && !(o.review === 'changes' && Array.isArray(findings) && findings.length >= 1 && findings.length <= MAX_FINDINGS
      && findings.every((x) => typeof x === 'string' && x.trim() !== '' && x.length <= MAX_FINDING))) {
    return fail(`review must be "pass", or "changes" with 1 to ${MAX_FINDINGS} findings`);
  }
  const control = { kind: 'review' as const, pass, findings: findings as string[] };
  if (o.verified === undefined) return { control };
  if (!Array.isArray(o.verified)) return fail('verified must be a list of requirement ids and evidence details');
  const verified: { id: string; detail: string }[] = [];
  const seen = new Set<string>();
  for (const raw of o.verified) {
    const item = obj(raw);
    const id = item?.id;
    const detail = str(item?.detail)?.trim();
    if (!validId(id) || !detail || detail.length > MAX_FINDING) return fail(`each verified requirement needs an id and 1 to ${MAX_FINDING} characters of evidence`);
    if (seen.has(id)) return fail(`duplicate verified requirement id ${id}`);
    seen.add(id);
    verified.push({ id, detail });
  }
  return { control: { ...control, verified } };
}

function parseDelegate(value: unknown): ParsedControl {
  const payload = obj(value);
  const agent = payload?.agent;
  const mode = payload?.mode;
  const task = str(payload?.task)?.trim();
  const requirements = payload?.requirements;
  if (!validId(agent) || (mode !== 'consult' && mode !== 'notify') || !task || task.length > MAX_FINDING) {
    return fail(`delegate needs a team agent id, consult or notify mode and a task of 1 to ${MAX_FINDING} characters`);
  }
  if (!Array.isArray(requirements) || !requirements.length || !requirements.every(validId) || new Set(requirements).size !== requirements.length) {
    return fail('delegate needs a nonempty list of distinct requirement ids');
  }
  return { control: { kind: 'delegate', agent, mode, task, requirements } };
}

function toKind(o: Record<string, unknown>, kind: ControlKey): ParsedControl {
  switch (kind) {
    case 'git':
      return o.git === 'commit' || o.git === 'merge' || o.git === 'push' ? { control: { kind: 'git', action: o.git } } : fail('git must be commit, merge or push');
    case 'team': {
      if (!Array.isArray(o.team) || o.team.length === 0) return fail('team needs at least one pick');
      const picks: TeamPick[] = [];
      for (const p of o.team) {
        const agent = str(obj(p)?.agent);
        const reason = str(obj(p)?.reason);
        if (!agent || !reason) return fail('each pick needs an agent and a reason');
        picks.push({ agent, reason });
      }
      if (o.difficulty !== undefined && o.difficulty !== 'easy' && o.difficulty !== 'hard') return fail('difficulty must be easy or hard');
      const parsed = parseRoles(o);
      if ('error' in parsed) return parsed;
      const roles = Object.keys(parsed.roles).length ? { builders: [], ...parsed.roles } : undefined;
      return { control: { kind: 'team', picks, leftOut: typeof o.leftOut === 'string' ? o.leftOut : '', ...(o.difficulty !== undefined && { difficulty: o.difficulty }), ...(roles && { roles }) } };
    }
    case 'roles': {
      const value = obj(o.roles);
      if (!value) return fail('roles needs planner, builders, codeReview or securityReview');
      const parsed = parseRoles(value);
      if ('error' in parsed) return parsed;
      if (!Object.keys(parsed.roles).length) return fail('roles needs planner, builders, codeReview or securityReview');
      return { control: { kind: 'roles', roles: parsed.roles } };
    }
    case 'next': {
      const agent = str(o.next);
      if (!agent) return fail('next must be an agent id');
      if (o.level !== undefined && o.level !== 'light' && o.level !== 'standard' && o.level !== 'heavy') return fail('level must be light, standard or heavy');
      return { control: { kind: 'next', agent, ...(o.level !== undefined && { level: o.level }) } };
    }
    case 'ask': {
      const question = str(o.ask);
      if (!question) return fail('ask must be a question');
      const list = o.choices ?? [];
      if (!Array.isArray(list)) return fail('choices must be a list');
      if (list.length > MAX_CHOICES) return fail(`at most ${MAX_CHOICES} choices`);
      const choices = list.map((c) => (typeof c === 'string' ? c.trim() : ''));
      if (choices.some((c) => c === '' || c.length > MAX_CHOICE)) return fail(`choices must be 1 to ${MAX_CHOICE} characters`);
      if (o.routine !== undefined && typeof o.routine !== 'boolean') return fail('routine must be a boolean');
      return { control: { kind: 'ask', question, choices, ...(o.routine === true && { routine: true }) } };
    }
    case 'review':
      return parseReview(o);
    case 'delegate':
      return parseDelegate(o.delegate);
    case 'align': {
      const parsed = parseRequirements(o.align, true);
      return 'error' in parsed ? fail(parsed.error) : { control: { kind: 'align', requirements: parsed.items } };
    }
    case 'plan': {
      if (o.plan !== true) return fail('plan must be true');
      if (o.requirements === undefined) return { control: { kind: 'plan' } };
      const parsed = parseRequirements(o.requirements);
      return 'error' in parsed ? fail(parsed.error) : { control: { kind: 'plan', requirements: parsed.items } };
    }
  }
}

/** Splits a reply into its visible body and the control of its last ark block. */
export function parseReply(text: string): { body: string; control?: Control; board?: BoardOp[]; error?: string } {
  const blocks = [...text.matchAll(BLOCK)];
  const body = text.replace(BLOCK, '').trim();
  if (blocks.length === 0) return { body };
  return { body, ...toControl(blocks[blocks.length - 1][1]) };
}

const QUOTE_MAX = 80;

/**
 * What the agent is told about a message's attachments. An image travels as an image next to the text, so
 * only its name appears here; a text file is pasted in, because the agent has no access to Ark's folders.
 */
function attached(list: Attachment[] | undefined, readText: (a: Attachment) => string | undefined): string {
  return (list ?? [])
    .map((a) => {
      if (a.kind === 'image') return `
(attached image: ${a.name})`;
      const body = readText(a);
      return body === undefined ? `
(attached file ${a.name} could not be read)` : `
--- ${a.name} ---
${body}
--- end of ${a.name} ---`;
    })
    .join('');
}

/** The transcript an agent receives: the messages it has not seen, minus its own, one labelled paragraph each. */
export function formatForAgent(
  unseen: ThreadMessage[],
  all: ThreadMessage[],
  names: Record<string, string>,
  self: string,
  readText: (a: Attachment) => string | undefined = () => undefined,
): string {
  const nameOf = (id: string) => names[id] ?? id;
  const labelOf = (m: ThreadMessage | undefined) => (m?.kind === 'agent' ? nameOf(m.agent) : 'User');
  const quote = (m: ThreadMessage | undefined) => {
    const t = m && 'text' in m ? m.text : '';
    return t.length > QUOTE_MAX ? `${t.slice(0, QUOTE_MAX)}…` : t;
  };
  const lines: string[] = [];
  for (const m of unseen) {
    if (m.kind === 'agent') {
      if (m.agent === self) continue;
      const ask = m.control?.kind === 'ask' ? `\n(asked the user: ${m.control.question})` : '';
      const c = m.control;
      const review = c?.kind !== 'review' ? '' : c.pass ? '\n(review: pass)' : `\n(findings:\n${c.findings.map((f) => `- ${f}`).join('\n')})`;
      const verified = c?.kind === 'review' && c.verified?.length ? `\n(review evidence:\n${c.verified.map(({ id, detail }) => `- ${id}: ${detail}`).join('\n')})` : '';
      lines.push(`[${nameOf(m.agent)}] ${m.text}${ask}${review}${verified}`);
    } else if (m.kind === 'user') lines.push(`[User] ${m.text}${attached(m.attachments, readText)}`);
    else if (m.kind === 'note') lines.push(`[Ark] ${m.text}`);
    else if (m.kind === 'reaction') {
      const target = all.find((x) => x.seq === m.target);
      lines.push(`[User reacted ${m.emoji} to ${labelOf(target)}: "${quote(target)}"]`);
    }
  }
  return lines.join('\n\n');
}
