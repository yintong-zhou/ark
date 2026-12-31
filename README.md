<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="resources/ark-orizzontale-colore-negativo.svg">
  <img src="resources/ark-orizzontale-colore.svg" alt="Ark" height="96">
</picture>

# Ark

**Where teams of AI agents work together, on any kind of work.**

</div>

Ark is a local, open-source desktop app for Windows that brings the agents on your machine (Claude Code, Codex,
OpenCode) into one place. Its agents are specialists for any kind of work (engineering, marketing, business, sales,
operations, finance, people, editorial, legal), not only for code. Ark stores your data locally. Agents use your
CLI subscriptions or an optional [OpenRouter API key](#openrouter).

- **[Usage](#usage-at-a-glance)**: context, 5-hour and weekly limits of each agent (Settings > Usage).
- **[Agents](#agents)**: a catalog of role-based agents, with ready-made teams for many kinds of work (Settings > Agents). Settings opens from the gear at the bottom of the left rail; Chat has its own icon above it.
- **[Threads](#threads)**: a team of agents plans with you, then builds in an isolated Git worktree.
- **[Task board](#task-board)**, **[Files and editor](#files-and-editor)**, **[Terminal](#terminal)**,
  **[Git](#git)** and **[Browser](#browser)**: the tools to follow the work without leaving Ark.

> [!NOTE]
> OpenCode is detected, but running it from Ark is on hold. Threads and builds run on Claude Code, Codex or OpenRouter.

## OpenRouter

1. In **Settings > Integrations**, paste your OpenRouter API key and choose **Connect**. Ark verifies it and
   saves it encrypted for your Windows account. You can replace or disconnect the key here.
2. In **Chat**, pick an agent and choose **OpenRouter** under **Model**. Search by name or ID, or paste a
   chat model ID such as `openai/gpt-4o-mini`. Manual entry works even when the catalog is unavailable.
   The choice applies to this chat. No project folder is required.
3. To save a model for an agent or the Head of Staff, edit it under **Settings > Agents**.
   Select **OpenRouter**, choose the model and save. An agent file stores `engine: openrouter:provider/model`.

OpenRouter agents use a fixed model and no installed skills. In Chat, and in threads as planners, advisors or
reviewers, they have no access to your files. **Auto** stays on local engines. Transcription models, batch endpoints
and the paid `:online` web plugin are outside the chat integration.

**OpenRouter builders** take part in the build when **Can change files** is on and the model supports tool calling (the
model list marks it). A builder can list, read, create and edit text files up to 128 KiB in the thread's worktree, only
during its own phase. It cannot delete files, follow links, or open `.git`, `.env` files and files named like keys or
credentials. Changes follow the thread's permissions: a card each in **Ask**, no card in **Auto** and **Full access**. It has
no shell: Ark installs npm dependencies and runs the project's checks after its turn, once you allow project code. New
packages need a card of their own, except in **Full access**. A turn is limited to 50 requests and 150 file operations.
An OpenRouter reviewer sees only the diff, up to 100,000 characters: Ark notes in the thread when it was longer.

OpenRouter and its providers receive the agent prompt and conversation context, including attachments, any project
details, plans or diffs included in a thread, and the contents of the files a builder reads. Calls can incur charges. Ark shows token counts and the
cost returned by OpenRouter when available. Set a spending limit on your key to control API charges.

## Usage at a glance

Ark shows, for the agents installed on your machine:

- **Each open session's context**: how full it is, so you can decide when to compact or hand off.
- **The 5-hour and weekly limits** of each agent, with time to reset.
- **History** of the last 7 days, and **which account** each agent is signed in with.

The usage view only reads. It never runs the agents and never sends anything anywhere.

| Agent       | Where the numbers come from                                                                |
| ----------- | ------------------------------------------------------------------------------------------ |
| Claude Code | Its status line (after you click **Connect status line**) and `claude auth status`         |
| Codex       | Its local session files in `~/.codex/sessions` (read-only) and `codex app-server`          |
| OpenCode    | Detection only for now                                                                     |

### The Claude Code status line

Claude Code shares context and limits only through its status line. **Connect status line** changes the `statusLine`
entry in `~/.claude/settings.json` so it runs a small Ark script first. Your own status line keeps running unchanged.
Ark backs up `settings.json` before changing it, and **Disconnect** restores the original entry. Projects that set their
own `statusLine` in `.claude/settings*.json` won't report to Ark. Limits appear after a session's first response, on Pro
and Max plans.

> [!IMPORTANT]
> Before uninstalling Ark, click **Disconnect** so Claude Code goes back to your own status line. Otherwise
> `settings.json` keeps pointing at Ark's script. If you already uninstalled, restore the `statusLine` entry from the
> latest backup in `%APPDATA%\ark\backups`.

## Agents

Ark keeps a catalog of agents. Each agent is a Markdown file in `%APPDATA%\ark\agents`, so you can edit it in any
editor and keep it in Git. It has a role prompt, an engine (Claude Code, Codex or OpenRouter), and the list of skills it may use.

- **Head of Staff**: Ark has a built-in coordinator. The catalog starts empty; create agents or add a team before starting a thread.
- **Import**: copy agents from `~/.claude/agents` and from Claude Code plugins installed under `~/.claude` into the catalog.
- **New agent**: choose a profile image, alias, role and unique username, then set its task, model, file permissions, skills and system prompt. Lock a model when it must always be used.
- **Draft with AI**: describe an agent in one sentence and a light-tier agent writes a draft for you to approve.
- **Write with AI / Improve with AI**: beside the system prompt. A light, read-only writer builds the prompt from the agent's name, role, task, file permissions and skills, or improves the prompt that is already there (keeping its intent and specific instructions). The result lands in the field for you to edit before saving. It is one call to your Claude Code or Codex subscription.
- **Faces**: each agent gets a different face from a gallery of 24 small robots, or your own image. Faces blink every few seconds, each on its own rhythm; the animation is off when Windows is set to reduce motion.
- **Import skill**: in the Skills field of an agent (or of the Head of Staff), choose a folder with a `SKILL.md` and Ark copies it to `%APPDATA%\ark\skills` (up to 200 files and 5 MB, no links followed). It shows as `Ark`, wins over an installed skill of the same name, and `Remove` sends the copy to the Recycle Bin. Only skills selected for the agent are copied into its session.
  Automatic discovery reads skills under `~/.claude`, `~/.codex` and Ark's own skills folder. Plugins must resolve under `~/.claude`, and links must stay inside their source root; other skills can be imported explicitly.
- **Chat**: pick an agent, then choose a project folder for Claude Code or Codex, or a chat model for OpenRouter.

Each agent sees only its own skills. Ark passes Claude the project's root `CLAUDE.md`, `CLAUDE.local.md` and `.claude/CLAUDE.md` as instructions; Codex uses the project's `AGENTS.md` or `CLAUDE.md`. Your personal instructions, memory, other skills, plugins and MCP servers are left out: Claude Code's
auto-memory is turned off. Codex loads `~/.codex/AGENTS.md` (or `AGENTS.override.md`) into every session and cannot be
told not to, so when you have one Ark runs its Codex agents with a separate Codex home, `%APPDATA%\ark\codex-home`. It
starts with only a link to your Codex login: Ark never reads or copies the login, and your `~/.codex/config.toml` does not
apply there. On Windows the link needs Developer Mode. Without it, or with the login in the system keyring, Ark refuses to
start Codex agents until you sign in once for Ark (`codex login` with `CODEX_HOME` set to that folder). In this step every agent is read-only, on both engines: a
Claude agent can read the project but has no edit, write or shell tools; a Codex agent runs in a read-only sandbox.

Agents never change `~/.claude` or `~/.codex`: Ark only reads skills and agents there, and copies the skills an agent
needs into a private folder for each session. The engines themselves still keep their usual session logs
(`~/.claude/projects`, and `~/.codex/sessions` or `%APPDATA%\ark\codex-home\sessions`; the usage view reads both). (Only **Connect status line**, above, edits `settings.json`.)

Thread sessions also receive role-appropriate communication guidance: a bundled Humanizer adaptation for general roles,
or bundled Ponytail and i-have-adhd adaptations for technical roles when the corresponding installed skill is available
and permits automatic invocation. The adaptations contain no personal voice profile, plugin hooks or tool grants. Ark
shows a thread note when an automatic style is unavailable; explicitly selected skills retain their own invocation rules.
Ark refuses selected skills with certain incompatible hooks, tool grants, paths or links, but these checks are not a proof
that arbitrary skill instructions cannot refer to personal data.

`npm run test:live` checks this against the real engines. It makes a few cheap calls on your Claude Code and Codex
subscriptions.

### Ready teams

Under **Agents > Ready teams** you find templates of whole teams, each led by a lead who plans, with builders who write the deliverables and reviewers who check quality and risk: **IT Services**, **Marketing**, **Business & Strategy**, **Sales & Customers**, **Operations & Management**, **Finance & Admin**, **People & Hiring**, **Editorial & Content** and **Legal & Compliance**. **Add team** copies the profiles into your catalog without replacing existing files. Open a team to see its agents and press **Use** on any single one: it opens in the agent form, and nothing is saved until you press Save. Every team has its own human role (for example `@head_of_marketing`), which is you and never an AI agent. Agents in the finance, people and legal teams prepare work for you and for qualified professionals; they do not give licensed advice. Builders write documents, copy, plans and tables as files in the thread's worktree (a Git folder); nothing is sent, published or paid by an agent.

#### IT Services team

The catalog includes the 14 profiles from [IT Services standard](docs/agents/it-services.md): Nova, Jarvis, Killua and
Atlas lead product, development, QA and DevOps, with Pixel, Sage, Orion, Forge, Gon, Echo, Scout, Bolt, Helix and Cipher
as specialists. Profiles carry their role, reporting line, handoff rules and L1/L3 decision boundaries. You are
`@head_of_engineering`; this human role is never an AI agent.

Add IT Services to copy missing profiles into your catalog without replacing existing files. **Update team** asks before replacing its profiles and restores deleted members; edits to those profiles are lost. Its developers build, its tech lead reviews code and its security agent reviews security. Agents use usernames such as `@frontend_dev` for mentions and task assignments. The Head of Staff chooses the team and its roles for each thread. Use **New team** on the Agents page to group catalog agents (one team per agent, collapsible, stored in `agent-teams.json`); teams only organize the list and have no effect on how the Head of Staff builds a thread.

Agents are read-only in Chat and planning. During a build, the thread's selected builders work in its worktree and its reviewers review each phase. The hierarchy in the IT Services profiles is prompt guidance, not a separate scheduler. OpenCode execution and configuration remain on hold.

## Threads

A **project** is a local folder that is a Git repository (Ark offers **Initialize Git** when it is not). A **thread** is
one piece of work in a project: a conversation between you and a team of agents from the catalog. Each thread keeps its
transcript on disk in `%APPDATA%\ark\threads`, so it survives closing Ark.

Delete a thread with the × beside its name; Ark moves its conversation and attachments to the Recycle Bin. Pause it first;
Ark removes a clean worktree, keeping its branch, and blocks deletion when the worktree has uncommitted changes.
**Remove project** hides the project from Ark, keeping its threads,
worktrees and original folder. Running threads are paused. Add the same folder again to restore it.

- **Permissions**: each thread has its own permission menu alongside the composer, set before you start it and changeable later
  (a change stops the thread's agent sessions, so no agent keeps working under the old setting; send a message to continue):
  - **Ask for approval**: you approve the team and the plan, and every risky action shows a card.
  - **Approve for me**: the team picks its members, agrees on routine choices and goes from
    a valid plan straight into the build. Members' questions go to the Head of Staff, who asks you only about
    missing intent, scope changes, sensitive decisions or real blockers. Ark itself allows only edits inside the worktree
    (not `.git`, `.claude`, `.codex`, `.env*` or credential files) and, once you allow the repository's code (see
    **Project code consent**), test and lint commands: `npm test` / `npm run typecheck|lint|test|build`, also in a
    subfolder with `--prefix web`, `ruff check` / `ruff format --check` and `pytest`, with relative paths only and
    only a short list of harmless flags (flags that write output, set a root or load a plugin or another config need a
    card); anything else, including compound shell commands, still shows a card. A Codex builder cannot run in Ask or
    Auto because its protocol has no complete pre-action gate. Automatic routing gives this role to Claude.
  - **Full access** (the default for new threads): the builder's tools run without approval prompts, including writes outside the worktree and network
    access. Read-only agents stay read-only in every mode.
  Threads created before this setting existed open as **Ask for approval**.
- **Individual permissions**: open **Team** and select the mode under an agent's name, including the Head of Staff.
  **Inherit** follows the thread setting. An individual setting stays with this thread across restarts and can only
  restrict the thread's current mode. Raising the thread limit restores any saved preference it had limited.
  Changing the active agent's effective permissions stops its turn and expires its tool requests. Send a message
  to continue. Changes to other agents leave the current turn and Ark's checks running. The catalog stays unchanged.
  The Head's mode controls automatic team selection and the plan author's mode controls automatic build startup.
  A Codex builder needs **Full access** at both levels. Ark's own project checks follow the thread setting.
- **Technical decisions**: in **Approve for me** and **Full access**, agents choose routine implementation details
  using project conventions and briefly report the decision. An agent that flags a routine question gets one
  chance to resolve it before normal escalation. Sensitive actions and review waivers keep their approval rules.
- **Live progress**: the thread header shows the current phase, who is working, the action and elapsed time, even
  while you scroll or open **Tasks**. Ark reports its own work during setup, commits and checks. The timer measures
  the current turn or Ark operation. Activity stays in memory and shows no commands or paths.
- **Team phase**: when you start a thread, the Head of Staff reads your request and proposes a team from the catalog,
  with a one-line reason for each agent. In **Ask for approval** you edit the list and press **Approve team**, and nobody
  else speaks until you do; otherwise the team starts at once.
- **Planning**: the Head of Staff gives the floor to one agent at a time. Only one agent speaks per turn, and each
  agent sees only its own skills, as in Chat. After 20 agent turns without a plan, the Head of Staff summarizes and asks you
  how to continue.
- **`@you`**: an agent that needs your decision tags you. The thread is marked **Your turn** (an Accent bar on the
  message and the thread) and the team pauses until you answer, with the quick replies the agent offers or in your own
  words. You can also write at any time (to steer the team, or `@` an agent to talk to it) and **Pause** a running turn.
- **Mentions and tags**: type `@` to pick an agent and `#` to label the thread (`#bug`, `#ui`). A tag stays on the
  thread, shows as a chip in the message and in the project's sidebar, and a click on it narrows the thread list.
- **Files and images**: attach with the paperclip, a drop or a paste (up to 5 per message). Images (png, jpg, gif, webp,
  5 MB each) reach the agents as images; text and code files (200 KB each) are pasted into the message they read. Other
  types are refused, since agents only see what Ark gives them. Attachments live in the thread's `files` folder.
- **Formatting**: agent messages and the plan card render Markdown (headings, bold, lists and checklists, code, tables,
  quotes), in threads and in Chat. Raw HTML in a message shows as text. Document links within the project or selected worktree open in Ark; other links stay inside the conversation.
- **Emoji**: the smiley in the composer opens a grid of emoji.
- **Reactions**: hover over an agent message or focus its buttons with the keyboard to mark a good or bad answer.
  The actions sit beside the model badge and stay available on grouped replies. Agents see your reaction on their next turn.
- **The plan card**: when the planner finishes, its plan appears as a card in the thread and is saved as `plan.md` in the
  thread's folder. In **Ask for approval**, **Start build** approves it; otherwise the build starts by itself.

- **Build phase**: **Start build** creates a Git worktree on a new branch `ark/<title>-<id>` under `%APPDATA%\ark\worktrees`. The plan is committed there first. Each phase is built by its assigned builder, followed by Ark's checks and the thread's code and security reviewers. A missing review is skipped only after you explicitly allow it on a card, in every permission mode. The Head of Staff raises blocked work and summarizes the result.
- **Build evidence and recovery**: new builds track the requested requirements and whether each needs a passing project check, an independent review or your manual confirmation. The build panel shows evidence tied to a revision, blockers, attempts and read-only consults. A consult can diagnose an open requirement but cannot edit files; Ark commits the builder's work before it starts. A requirement is not complete just because an agent says it is. If you write during a build, the Head of Staff realigns the requirements; dropping one you approved, or moving it off its project check, needs your approval on a card.
- **Build limits**: a build gets 20 steps per planned phase in one shared budget for development, checks, reviews, retries and delegations. At the limit, **Extend budget +20** adds another 20 steps. You can also set an optional USD limit before starting. Cost uses reported model and token counts at the app's API price estimates; unknown pricing blocks a capped build. A model turn is charged after it finishes, so one turn can take the estimate past the limit before Ark can stop the next action. These figures are estimates, not a subscription or provider bill.
- **Paused builds**: blocked or partial work shows what is missing and how to resume. After an interrupted builder turn, inspect the worktree before resuming so Ark can reconcile any changes. Manual requirements can be confirmed only against the reviewed, unchanged revision. Cancelling keeps the worktree. The build summary reports verified and incomplete requirements separately.
- **Native engine limits**: Ark records its own checks, review evidence and user confirmations. It cannot certify effects performed inside a native engine that Ark cannot observe, or guarantee that a native tool did not act before an interruption. If an operation's result is uncertain, Ark pauses for inspection instead of repeating it automatically.
- **Earlier builds**: threads created before requirement tracking keep their historical build flow and can still be continued. They do not gain requirement evidence or the new step and cost panel retroactively.
- **After a build**: the thread stays open for questions and follow-up work, including after restarting Ark. A further change goes through planning and a new build cycle on the same branch and worktree, with checks and review gates applied again. Earlier build history remains available. If the worktree was removed or is missing, the conversation remains available but Ark cannot start another build there or recreate it silently.
- **Difficulty and models**: for an easy change, the first builder writes a short plan without a discussion. For a hard request, the Head of Staff involves a manager-type agent and sends the planner a heavy-level turn. A locked exact model stays fixed; unlocked agents may run a turn at the selected level. Auto sessions are balanced between installed engines and keep their chosen engine for the session.
- **Thread cost**: the team panel shows tokens per model (input with cached included, cached, output) and an estimated USD
  cost at standard public API list prices. It is an estimate, not a subscription or API bill: cache writes count as plain
  input, and long-context, regional, fast-mode and discounted rates are not applied. Models whose price cannot be worked out
  from the summed tokens (unknown models, Claude Haiku 5.5, gpt-5.6-sol while its price is promotional) read
  "API estimate unavailable". It also shows how the usage windows moved while the thread ran, for example
  `Claude 5h 41% → 44%`, marked "Including your other sessions" because a window counts all your usage. The build summary
  lists the same.
- **Approvals**: build agents can edit files in the worktree, but anything risky (installing packages, network commands,
  commands outside the worktree) shows an approval card with the agent, the tool and the command. **Allow** or **Deny**
  it; a card that was not answered before its turn ended shows "Expired". A thread that waits on an approval gets a badge.
  Claude starts in safe mode, and non-Full sessions also use restricted mode to ignore mutable project settings.
  Ark still checks `.claude/settings.json` before startup and rejects unsafe keys. It supplies the agent's selected
  skills as private files and checks startup for unexpected skills and plugins. A project `CLAUDE.md` (or a file it
  imports) with an `@` import outside the project also blocks Claude agents; Codex is not affected.
- **Project code consent**: outside Full access, the first time Ark would run the project's checks in a thread, a card
  "Developer wants to use this repository's code" asks once. **Allow**: Ark runs the checks after each builder turn,
  and the Claude builder's check commands need no card. **Deny**: Ark runs no checks (the thread says so) and each check
  command the builder runs asks for approval. The answer is saved with the thread, survives restarts and permission
  changes, and there is no card when the project has no checks. Full access never asks.
  The Python flag list is a second layer: repository config (`pytest` addopts, ruff `cache-dir`/`extend`) can set the
  same options without a flag. The project code consent card is the protection against running repository code with
  your permissions.
- **Checks**: after each builder turn Ark runs the checks it finds: the `typecheck`, `lint`, `test` and `build` scripts of
  `package.json` at the root and in direct subfolders (`npm --prefix web run test`), `ruff check .` when the Python project
  configures ruff, and `python -m pytest -q` when it configures pytest or has a `tests` folder. The builder is told the
  exact commands. A check whose tool is not installed is reported as skipped, not failed. Pause and a permission change
  stop running checks; the thread shows as running for up to about 10 seconds until they exit, then goes idle (with a
  note if processes the checks started may still be running).
- **Dependencies**: a new worktree has no `node_modules` (root or subfolder) and no Python environment, so the developer
  is told to run `npm ci` / `npm --prefix web ci`, or to create a git-ignored `.venv` that Ark then uses for the Python checks.
  An OpenRouter builder has no shell, so Ark installs before the checks: `npm ci` under the project code consent, and
  `npm install` for dependencies the builder added or changed, with its own card outside **Full access**. The updated lock
  file is committed with the phase. `node_modules` must be git-ignored. With yarn, pnpm or bun, or when the install fails
  for reasons outside the project, the build stops and says what to do.
  Installing is one approval card per thread outside Full access; Ark never installs anything by itself.

If Ark is closed during a turn, the thread notes it and continues when you send a message.

A planning session that ends a turn at 40% of its context or more does one of two things, so a thread can run for a long
time. Choose which, and the percentage per engine, under **Settings > General > Long sessions**:

- **Handoff** (default): the agent writes notes for itself and restarts in a fresh session.
- **Auto compact**: Claude Code or Codex summarizes the conversation and the same session goes on. If the engine cannot
  compact, the thread says why and the agent hands off instead. If the session is lost (Ark restarts, you pause the agent
  during its turn), the new one reads the thread again from the last handoff, or from the start.

The theme and usage view live under **Settings > General** too, the engines on this machine
(account, plan, version, and **Add manually** for one Ark did not find) and the status line under **Settings > Integrations**.

`npm run test:live` also starts a real thread on the light tier and checks that the Head of Staff answers with a team
proposal or a question, runs the approval round trip (deny and allow) with a Claude build agent, and checks that a
Codex builder is refused in Ask mode.

Claude safe mode disables automatic project instruction and skill discovery, including nested `CLAUDE.md` files and
`.claude/rules`. Ark supplies the root instructions and the agent's selected skills explicitly; native skill slash
commands are unavailable. Root instruction imports on their own line are expanded inside the project. Claude Code must
support `--safe-mode` and `--restricted`; older versions that do not support them cannot start an isolated session.
Managed organization hooks remain outside Ark's control. The isolation behavior has not been verified with a paid turn.

Known limit: Ark does not rely on Codex's experimental skill roots (codex-cli 0.132.0 lacks them, 0.167.0 has them
again). It turns off every skill Codex finds and gives a Codex agent its own skills as a list (name, description, file)
in its instructions; the agent reads the SKILL.md on request. Codex agents therefore have no native `$skill` mentions.
Live-tested with codex-cli 0.167.0; 0.132.0 cannot talk to the current model service. Ark also turns on Codex's
Windows sandbox (`windows.sandbox = "unelevated"`, no admin rights; without it Codex runs commands unsandboxed on
Windows) and refuses to start a Codex agent if a read-only command can still write.

## Task board

Open a thread and press **Tasks** to view its board. Add a title, optionally assign an agent from the thread's approved
team, add a note on where the card stands, and choose **To do**, **In progress**, **Blocked** or **Done**. Change a
card's status from its menu or by dragging it to another column, or use **Edit** to rename or reassign it. **Delete** asks first. **Conversation** returns
to the messages.

The board is saved with the thread and survives restarting Ark. Each card shows when it started, how long it has run or
took, and who last changed it (you or an agent). Agents receive the board on their next turn, including fresh build
sessions. Assignment does not start an agent or change the team's turn order; editing cards leaves running turns and
approval cards alone. Up to 100 tasks per thread, titles up to 200 characters, notes up to 300.

**The Head of Staff and the planner keep the board for you.** Only they can change it: they add cards and move them
(`board` in their Ark block, beside the usual instruction or alone), and Ark posts a line in the conversation with what
changed and what it refused (an agent outside the team, an unknown card). Other agents read the board but cannot edit
it, and no agent can delete a card. You can still edit everything yourself.

**During a build Ark moves one card per phase.** Each phase gets a card (a card with the phase's title is reused): In
progress with its step (building, code review, security review) while it runs, Blocked only when the phase is blocked,
Done when it is built. A card in Blocked never stops the build by itself; only a blocked phase does. Manual checks (on a
device, by hand) never block a phase either: builders and reviewers list them for you, and the build summary repeats
them. An agent skill that is not installed is skipped: the agent runs without it and the thread says so once.

**Progress bar.** Under the thread's title a bar shows how far the thread is: while a build runs it counts the plan's
phases (Ark moves them), otherwise the board's done cards (one in progress counts as half). It is hidden when there is
nothing to measure. There is no time estimate: Ark shows what is done, not a guess about what is left.

## Files and editor

- **Workspace column**: the button at the right end of the tab strip hides and shows the right column (Team, Files, Git). Ark remembers the choice.
- **Files**: choose **Files** in the right workspace column, beside **Team** and **Git**. Threads stay on the left.
  Files shows the project folder as a tree,
  or the open thread's build worktree once it has one. Right-click for new file, new folder, rename, delete (to the
  Recycle Bin), reveal in Explorer and copy path. Entries Git ignores (by any `.gitignore`, including nested ones and
  `!` exceptions) are shown in italic and dimmed, with "Ignored by Git" in their tooltip.
- **Editor**: files open in tabs next to the thread, in Monaco (the editor of VS Code): highlighting, find and replace,
  multiple cursors. Ctrl+S saves, Ctrl+W closes the tab. The team panel shows while the thread tab is active.
- **Agents writing the same file**: an open file with no unsaved edits reloads when it changes on disk. With unsaved
  edits, a bar asks to **Reload** or **Keep mine**; a save never overwrites a newer version on disk without that click.
  Closing Ark with unsaved files asks first.
- Binary files and files over 5 MB are not opened; a file that is not UTF-8 opens read-only.

## Terminal

- **Ctrl+`** (the key left of 1) or **+ > Show terminal** in the tab strip opens a panel under the thread or file,
  so you can chat and run commands side by side. Drag its top edge to resize it.
- **+ > New terminal** in the tab strip starts PowerShell, Command Prompt or Git Bash (when Git for Windows is installed).
  The menu has a search field and works with the arrow keys and Enter; Escape closes it. A new terminal opens in the
  project folder, or in the thread's worktree when the Files view's folder picker is set to it.
- Ctrl+C copies when text is selected, otherwise it stops the running command; Ctrl+V pastes.
- Terminals keep running while you visit Usage or Agents. Reloading or closing Ark ends them.

## Git

- **Git view**: choose **Git** in the right workspace column, next to Team and Files. It shares the Files view's folder picker
  (the project or the thread's worktree) and works when that folder is a repository's root; a project without Git
  shows **Initialize Git**. From top to bottom: the branch and upstream, a message box (Ctrl+Enter commits), a split
  action button, then the changed files in collapsible **Merge conflicts**, **Staged changes** and **Changes** groups. Empty groups are hidden; with nothing
  changed the view says `No changes`.
- **Stage all and Commit**: with nothing staged the main button reads **Stage all**. After staging it reads **Commit**
  and commits the index. The dropdown also offers **Commit all** when nothing is staged, which stages every change
  (new files too) and commits. Ctrl+Enter keeps the same commit behavior. Commit all is never offered while a conflict is open.
- **Stage, unstage and discard**: hover a row, or a group's header for all its files. Discard asks first. A changed
  file goes back to its last committed or staged state, which can't be undone; a new file moves to the Recycle Bin.
- **Diffs**: click a row to open its diff in a tab next to the file tabs, `<name> (changes)` or `<name> (staged)`,
  side by side and read-only. **Open file** opens the normal editor. The diff follows the file as it changes. A
  conflicted file opens in the editor instead.
- **Letters**: changed files show a letter at the right, in the Git view and in the Files tree: `M` modified, `A`
  added, `D` deleted, `R` renamed, `U` untracked, `!` conflict. A folder with changes inside shows a dot.
- **Merges**: while a merge is in progress, a banner reads "Merging `<branch>`. Fix the conflicts, stage them, then
  commit." with **Abort merge**. Once no conflicts are left, Commit works with an empty message and keeps Git's merge
  message.
- **Branches**: click the branch name for the branch menu. Pick a branch to switch to it; one listed under **Remote**
  gets a local branch that tracks it. **Create branch…** starts a branch from the current commit and switches to it.
  **Delete branch…** asks first, and asks again if the branch isn't merged. With an upstream, the row shows `↑n ↓m`.
- **Fetch, Pull and Push**: open the dropdown beside Stage all/Commit. Without an upstream, **Publish branch** makes the
  first push. Pull only fast-forwards: when the branches have
  diverged, pull from the terminal to merge or rebase. A branch's first push goes to `origin` and sets its upstream.
  The refresh icon spins and the action's progress appears while it runs (up to 2 minutes); other Git actions wait for it.
- **Worktrees**: on the project root, the **Worktrees** section lists the repository's worktrees, the main one first,
  each with its branch and folder, and the thread that owns it. **Show** opens that thread on its worktree. **Remove**
  asks first and keeps the branch; a thread's worktree can go once the thread is done. When another program holds the
  folder (a terminal open in it, Explorer), the worktree is removed but its empty folder stays: close that program,
  then delete the folder. **Prune** forgets worktrees whose folders are gone.
- **Thread branch**: on a thread's worktree, this section shows `<branch> → <project branch>` and how many commits
  are left to merge. **Merge into `<branch>`** merges them into the project's branch with a merge commit. On a conflict
  the view moves to the project root with the merge banner. **Remove worktree** removes the thread's folder once the
  thread is done; the branch stays, and the folder picker goes back to the project.
- **Thread card**: when a thread's build has finished, its conversation ends with a card that shows the working branch, plus a Commit, Merge or Push button only when there is something to do (and why one is blocked). Nothing runs without your click and a confirmation.
- **No hooks**: Ark runs Git without the project's hooks, so pre-commit checks don't run. Use the terminal to run them.
- **Threads at work**: on a thread's worktree, every Git action waits while the team's turn is running. Status and diffs
  stay readable.

## Browser

- **Preview your project**: start its dev server in the terminal, then choose **+ > New browser tab** in the tab
  strip. The browser opens as a tab next to the thread and the files. Type the address (`localhost:5173` works, `http://`
  is added). Back, forward and reload sit next to the address.
- **Local addresses only**: `localhost`, names ending in `.localhost`, `127.x.x.x` and `[::1]`, on any port, over http
  or https (self-signed certificates are accepted for these). A link to another site opens in your default browser.
  When a page tries to go elsewhere on its own (a redirect to a hosted login, for example), Ark stops it and shows a bar
  with **Open in your browser**.
- **Comment on an area**: press **Select** (or Ctrl+Shift+S), drag a rectangle over the part of the page that's wrong,
  write what you want in the box beside it and press **Send to thread** (or Enter). The comment goes to the thread
  that's open in the project, as your message, with a picture of the area and a line naming the page and the element
  under it, so the team finds the code. Esc cancels. With no thread open, open one first; your comment stays.
  The message keeps the captured page's address even if the page later navigates. Resizing the page area cancels the
  selection and keeps your comment, ready to select again.
- **Isolated**: the page can't reach Ark or your files, and it can't open windows. Camera, notifications and downloads are
  refused. Its logins and storage live in a separate session that survives a restart.
- **Keys in the page**: Ctrl+R and F5 reload the page (not Ark), Ctrl+` toggles the terminal, Ctrl+W does nothing.
- The page stays loaded while you switch tabs, projects or areas. Reloading or closing Ark closes it.

## Look and motion

The interface is dark-first with one accent, and motion only explains something: the highlight glides to the selected rail tile, row or tab, a page fades in when you change screen, new messages rise into place, task cards slide between columns, usage gauges fill and their figures count to the new value. State changes ease instead of snapping. Nothing loops except the speaking dot and the agents' blinking, and everything that moves stops when Windows is set to reduce motion. Icons are line icons, never emoji; only reactions and the emoji you pick yourself are emoji.

## Run it

Install Ark with the Windows installer produced by `npm run dist`. The installer adds Ark to your user PATH. Open a
new terminal and run `ark start` to launch the app; uninstalling Ark removes its PATH entry. Existing terminals need to
be reopened to pick up the change.

Requirements: Windows, Node.js 22 or newer.

```sh
npm install
npm run dev
```

If `npm run dev` fails with "Electron uninstall", npm skipped Electron's download step. Run
`node node_modules/electron/install.js` once.

Other scripts: `npm test`, `npm run test:live`, `npm run typecheck`, `npm run lint`, and `npm run dist`, which builds the Windows installer
into `dist/`.

User data (agents, threads, worktrees, backups) lives in `%APPDATA%\ark`. Product scope is in [PROJECT.md](PROJECT.md).

## License

MIT
