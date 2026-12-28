@AGENTv2.md

# Ark: project notes

Local Electron desktop app for Windows (Node 22+) that puts Claude Code, Codex and OpenCode in one place: usage view,
agent catalog, and threads where a team of agents plans and builds. Product scope is in `PROJECT.md`, user-facing
behavior in `README.md`.

## Commands

- `npm run dev`: run the app (if "Electron uninstall": `node node_modules/electron/install.js`)
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`: the checks to run before reporting done
- `npm run test:live`: hits the real engines on the user's subscriptions (costs tokens). Ask first, never run unprompted.

## Layout

- `src/main/services/`: app logic. `adapters/` (agent detection and usage), `engines/` (Claude/Codex/OpenRouter sessions,
  isolation, project rules), `openrouter/` (API client and key, the builder's file tools), `threads/` (conductor, protocol, build rules, workspace/worktree, store), `files/`
  (explorer and editor: path guard, file operations, watcher), `git/` (the Git UI's runner and operations).
- `src/renderer/editor/`, `src/renderer/files/`, `src/renderer/git/`: module-level stores for open tabs (Monaco, loaded
  lazily), the file tree and the Git status.
- `src/main/services/terminals.ts`, `src/renderer/terminal/`: the user's terminals (node-pty in main, xterm loaded lazily).
- `src/renderer/motion.tsx`: the app's motion (the `motion` package): one easing, three durations, `Reveal`, `Highlight` (sliding selection), `Tween`. Only opacity, transform and clip-path animate, never layout; nothing loops except the speaking dot. `StateIcons.tsx` replaces emoji as icons. Agent faces (`components/faces.tsx`) are built from parts, use only the brand neutrals, and blink through the `.blink` group (CSS, per-agent rhythm); ids `face-01..24` are stored in agent files, never renumber them.
- `src/main/ipc/index.ts`: IPC handlers. `src/preload/index.ts`: the `contextBridge` API.
- `src/shared/`: types and pure logic used by both main and renderer.
- `src/renderer/`: React UI (`pages/`, `components/`, `hooks/`).
- `landing/`: the public website (Vite + React + Tailwind + motion, deployed on Vercel with Root Directory `landing`). Its own package, outside the app's checks and build; see `landing/README.md`.
- `tests/main`, `tests/shared`: unit tests (vitest). `tests/live`: real-engine tests. `tests/fixtures`, `tests/helpers`: shared test data.
- `docs/handoff/`: session handoffs (Italian, newest last). Read the latest before continuing earlier work.
- `docs/superpowers/`: specs and plans. `directives/` and `execution/` are currently empty.

## Rules specific to Ark

- Always use a hyphen (-) in place of an em dash (U+2014), in project text and responses.
- Ark only reads `~/.claude` and `~/.codex`. The one exception is **Connect status line** (edits `settings.json`, with a backup).
- Agents are isolated: each sees only its own skills; the user's memory, plugins and MCP servers are left out. Don't weaken `engines/isolation.ts`.
- Codex cannot skip the `AGENTS.md` of its home: when the user has one, agents run with `CODEX_HOME` = `%APPDATA%\ark\codex-home` (`sessionCodexHome`), whose `auth.json` is a link to the user's login. Never copy the login (Codex rotates the token) and never read it.
- Agents are read-only by default. Only a thread's builders build, during the build phase, inside a Git worktree `ark/<title>-<id>`; risky actions need an approval card, except in a thread set to **Full access** (`src/shared/permissions.ts`), which is the default for new threads and chats (the user can lower it; legacy threads stay **Ask**). Keep that the only bypass. A build skips a review only after the user allowed it on a card.
- OpenRouter agents have no local tools. Only the active phase's builder gets the file tools (`openrouter/build-files.ts`), limited to its assigned worktree; every write goes through the conductor's approvals. No shell: Ark installs its npm dependencies after project code consent, and new packages need a card outside **Full access** (so the builder may never write the npm lock file). The API key is encrypted with `safeStorage` and never leaves the main process, except to openrouter.ai. **Auto** never picks OpenRouter (it costs money).
- Ark ships agent and team templates for many kinds of work, not only coding (`services/teams.ts`: IT Services in `it-services.ts`, the other teams as data in `team-templates.ts` built by `team-profile.ts`). They are copied into the user's catalog and never run from the app. Agent ids are global across teams, so each template team prefixes its ids. The Head of Staff (`src/main/services/head-of-staff.ts`) is built in and is not a catalog file; the user's agents do the planning, building and reviewing.
- Ark's own Git runs without project hooks. Keep that.
- The Git UI runs git only through `services/git/run.ts` (no hooks, literal pathspecs, no prompts).
- The editor writes only inside a project folder or a thread worktree, when the user saves; the renderer sends a root and a
  relative path, and main checks every path (`services/files/guard.ts`). Deletes go to the Recycle Bin.
- The terminal is the user's own shell, not an agent: it gets the user's env minus `ELECTRON_*` (not `cleanEnv`) and is
  not isolated. All PTYs die on reload and quit. node-pty stays out of the asar (`electron-builder.yml`); never rebuild it.
- User data lives in `%APPDATA%\ark` (`agents`, `avatars`, `skills`, `threads`, `worktrees`, `backups`, `codex-home`, plus `agent-teams.json`).
- Codex skills are passed as a list in the instructions, not via native skill roots (codex-cli 0.132.0 lacks them).
- UI text is English. Colors and fonts come from `brand-guidelines.md`.

## Logo

- The logo is an ark with three slimes (the agents). Files are copied as supplied: `resources/` (`icon.ico` for the exe, window and installer; horizontal SVGs for the README), `src/renderer/assets/brand/` (in the app only through `components/Logo.tsx`) and `landing/public/` (site, favicon, social preview).
- Never regenerate `resources/icon.ico` from a PNG, by hand or with a tool: it holds different drawings for the small sizes, and they would be lost.
- Never redraw, recolour, rotate, stretch or add effects to the logo. The agents' faces are separate images: don't replace one with the other.
- Colour version on light grounds, `-negativo` / `-scura` on dark, one-colour versions on coloured grounds.
- Full logo and symbol from 48px of height; `ark-icona-media-*` from 32 to 47px; `ark-icona-piccola-*` below 32px, with "Ark" as text beside it if needed. Clear space: a quarter of the symbol's height.
