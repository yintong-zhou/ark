import { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Avatar } from '../Avatar';
import { cn } from '../cn';
import { Icon, type IconName } from '../Icon';
import { Intro, Section } from '../Section';
import { ENTER, SLIDE } from '../motion';

const POINTS: { icon: IconName; title: string; text: string }[] = [
  { icon: 'eye', title: 'Read-only by default', text: 'Agents read your project and talk. Only a thread\'s builders write files, and only in a Git worktree on their own branch.' },
  { icon: 'lock', title: 'Risky actions ask first', text: 'Installing packages, network commands and anything outside the worktree show an approval card, unless you set the thread to Full access.' },
  { icon: 'files', title: 'Each agent sees only its own skills', text: 'Your personal memory, plugins and MCP servers stay out of agent sessions.' },
  { icon: 'user', title: 'Nothing leaves your computer', text: 'No server and no account. Ark uses the Claude Code and Codex subscriptions you already have.' },
];

type Mode = 'ask' | 'auto' | 'full';
const MODES: { id: Mode; label: string; text: string }[] = [
  { id: 'ask', label: 'Ask for approval', text: 'You approve the team and the plan, and every risky action shows a card.' },
  { id: 'auto', label: 'Approve for me', text: 'The team goes from a valid plan into the build. Edits in the worktree pass, and so do the repository\'s test commands once you allow its code. Anything else still asks.' },
  { id: 'full', label: 'Full access', text: 'The builder\'s tools run without approval prompts, including network access. Read-only agents stay read-only.' },
];
const EVENTS = [
  { id: 'write', agent: 'Wren', face: 'face-02', title: 'Write a file in the worktree', detail: 'newsletter.md', passes: (m: Mode) => m !== 'ask' },
  { id: 'install', agent: 'Rune', face: 'face-07', title: 'Install packages', detail: 'npm install zod', passes: (m: Mode) => m === 'full' },
];

function Event({ e, mode }: { e: (typeof EVENTS)[number]; mode: Mode }) {
  const [answer, setAnswer] = useState<'allow' | 'deny' | null>(null);
  const auto = e.passes(mode);
  return (
    <div className="rounded-card bg-raised p-4 shadow-[0_8px_24px_rgb(0_0_0/0.35)]">
      <div className="flex items-center gap-3">
        <Avatar face={e.face} size={32} />
        <p className="text-[15px] text-ink">{e.agent} wants to use: {e.title}</p>
      </div>
      <pre className="mt-3 overflow-x-auto rounded-control bg-rail p-3 font-mono text-sm text-body shadow-[inset_0_1px_2px_rgb(0_0_0/0.5)]">{e.detail}</pre>
      <div className="mt-3 min-h-10">
        <AnimatePresence mode="wait" initial={false}>
          {auto ? (
            <motion.p key="auto" className="flex items-center gap-2 pt-2 text-[15px] text-muted" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={ENTER}>
              <Icon name="check" className="text-muted" />Runs without a card in this mode.
            </motion.p>
          ) : answer === null ? (
            <motion.div key="ask" className="flex gap-3" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <button type="button" onClick={() => setAnswer('allow')} className="h-10 cursor-pointer rounded-control bg-accent px-5 text-[15px] font-medium text-rail transition-[filter] hover:brightness-110">Allow</button>
              <button type="button" onClick={() => setAnswer('deny')} className="h-10 cursor-pointer rounded-control bg-sidebar px-5 text-[15px] font-medium text-ink transition-colors hover:bg-rail">Deny</button>
            </motion.div>
          ) : (
            <motion.div key="done" className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={ENTER}>
              <span className="flex items-center gap-2 text-[15px] text-ink"><Icon name="check" className="text-ink" />{answer === 'allow' ? `Allowed. ${e.agent} continues.` : `Denied. ${e.agent} was told.`}</span>
              <button type="button" onClick={() => setAnswer(null)} className="cursor-pointer text-sm text-muted underline underline-offset-4 hover:text-ink">Ask again</button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

export function Control() {
  const [mode, setMode] = useState<Mode>('auto');
  const current = MODES.find((m) => m.id === mode)!;
  return (
    <Section id="control" tone="content">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[5fr_4fr] lg:gap-16">
        <div>
          <Intro title="You decide what runs.">Every thread has its own permission mode. You set it before the thread starts and can change it later.</Intro>
          <ul className="mt-10 divide-y divide-line border-y border-line">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-4 py-5">
                <Icon name={p.icon} />
                <div>
                  <h3 className="text-lg leading-6">{p.title}</h3>
                  <p className="mt-1 max-w-[60ch] text-[15px] leading-6">{p.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <LayoutGroup id="modes">
            <div role="tablist" aria-label="Permission mode" className="flex flex-wrap gap-1 rounded-card bg-sidebar p-1">
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={m.id === mode}
                  onClick={() => setMode(m.id)}
                  className={cn('relative h-10 flex-1 cursor-pointer whitespace-nowrap rounded-control px-3 text-sm transition-colors', m.id === mode ? 'text-ink' : 'text-body hover:text-ink')}
                >
                  {m.id === mode && <motion.span aria-hidden layoutId="mode-hl" transition={SLIDE} className="absolute inset-0 rounded-control bg-raised" />}
                  <span className="relative">{m.label}</span>
                </button>
              ))}
            </div>
          </LayoutGroup>
          <p className="mt-3 min-h-[3.75rem] text-sm leading-5 text-muted">{current.text}</p>
          <div className="mt-4 grid gap-3">
            {EVENTS.map((e) => (
              <Event key={e.id + mode} e={e} mode={mode} />
            ))}
          </div>
        </div>
      </div>
    </Section>
  );
}
