import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, LayoutGroup, animate, motion, useInView, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { Avatar } from '../Avatar';
import { cn } from '../cn';
import { Intro, Section } from '../Section';
import { EASE, SLIDE } from '../motion';

type Example = { id: string; label: string; sentence: string; face: string; alias: string; role: string; task: string; engine: string; files: string; skills: string[]; prompt: string };

// Example agents. They show the shape of an agent file; none of them ships with Ark.
const EXAMPLES: Example[] = [
  {
    id: 'contract', label: 'Contract reviewer', face: 'face-05', alias: 'Clause', role: 'Contract reviewer',
    sentence: 'An agent that reads supplier contracts and lists the clauses a lawyer should see.',
    task: 'Read a contract and flag unusual or risky clauses.', engine: 'Auto', files: 'Read-only', skills: ['pdf', 'docx'],
    prompt: 'You are Clause, a contract reviewer. List every clause about liability, renewal, exclusivity and termination. Quote the clause, say in one line why it matters, and say when a lawyer is needed. Never give legal advice.',
  },
  {
    id: 'newsletter', label: 'Newsletter writer', face: 'face-02', alias: 'Pen', role: 'Newsletter writer',
    sentence: 'An agent that writes our monthly customer newsletter in a warm, plain voice.',
    task: 'Write the monthly newsletter from the notes in the thread.', engine: 'Claude Code', files: 'Can build', skills: ['humanizer'],
    prompt: 'You are Pen, a newsletter writer. Write for one reader and one action. Lead with the benefit, keep sentences short, and mark any claim you cannot source so a person can check it before it goes out.',
  },
  {
    id: 'books', label: 'Bookkeeper', face: 'face-09', alias: 'Ledger', role: 'Bookkeeper',
    sentence: 'An agent that turns a month of invoices and bank lines into a clean ledger draft.',
    task: 'Match invoices to bank lines and draft the monthly ledger.', engine: 'Codex', files: 'Can build', skills: ['xlsx'],
    prompt: 'You are Ledger, a bookkeeper. Work only from the files you are given and show how each total was computed. List what does not match and what you could not check. Your draft is for an accountant to review.',
  },
  {
    id: 'dev', label: 'Frontend developer', face: 'face-07', alias: 'Frame', role: 'Frontend developer',
    sentence: 'An agent that builds interface changes and keeps the typecheck green.',
    task: 'Implement UI changes in the thread worktree and run the checks.', engine: 'Claude Code', files: 'Can build', skills: ['frontend-design'],
    prompt: 'You are Frame, a frontend developer. Change only what the plan asks for, in small steps. Run the typecheck, lint and tests after each change, and report what failed instead of working around it.',
  },
];

/** Text that types itself: a number counts up and the visible slice follows it. */
function Typed({ text, delay = 0, cps = 60, className }: { text: string; delay?: number; cps?: number; className?: string }) {
  const reduced = useReducedMotion();
  const n = useMotionValue(reduced ? text.length : 0);
  const shown = useTransform(n, (v) => text.slice(0, Math.round(v)));
  useEffect(() => {
    if (reduced) return;
    const c = animate(n, text.length, { duration: text.length / cps, delay, ease: 'linear' });
    return () => c.stop();
  }, [text, delay, cps, reduced, n]);
  return <motion.span className={className}>{shown}</motion.span>;
}

const field = (i: number) => ({
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.5, ease: EASE, delay: 1.3 + i * 0.14 },
});

function Row({ i, label, children }: { i: number; label: string; children: ReactNode }) {
  return (
    <motion.div {...field(i)} className="grid gap-1 border-t border-line py-3 sm:grid-cols-[110px_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-[15px] text-ink">{children}</dd>
    </motion.div>
  );
}

function AgentCard({ e }: { e: Example }) {
  return (
    <div>
      <div className="rounded-control bg-rail px-3 py-2 shadow-[inset_0_1px_2px_rgb(0_0_0/0.5)]">
        <p className="text-xs text-muted">Draft with AI</p>
        <p className="mt-1 min-h-[3rem] text-[15px] leading-6 text-body sm:min-h-[1.5rem]">
          <Typed text={e.sentence} />
        </p>
      </div>
      <motion.div {...field(-1)} className="mt-5 flex items-center gap-3">
        <Avatar face={e.face} size={48} />
        <div>
          <p className="font-heading text-lg font-semibold text-ink">{e.alias}</p>
          <p className="text-sm text-muted">{e.role}</p>
        </div>
      </motion.div>
      <dl className="mt-4">
        <Row i={0} label="Task">{e.task}</Row>
        <Row i={1} label="Engine">{e.engine}</Row>
        <Row i={2} label="Files">{e.files}</Row>
        <Row i={3} label="Skills">
          <span className="flex flex-wrap gap-2">
            {e.skills.map((s) => <span key={s} className="rounded-full bg-raised px-3 text-sm leading-6 text-body">{s}</span>)}
          </span>
        </Row>
        <div className="grid gap-1 border-t border-line pt-3 sm:grid-cols-[110px_1fr] sm:gap-4">
          <dt className="text-sm text-muted">System prompt</dt>
          <dd className="min-h-[7.5rem] font-mono text-[13px] leading-6 text-body"><Typed text={e.prompt} delay={2.1} cps={110} /></dd>
        </div>
      </dl>
    </div>
  );
}

export function Creator() {
  const ref = useRef<HTMLDivElement>(null);
  const go = useInView(ref, { once: true, amount: 0.35 });
  const [id, setId] = useState(EXAMPLES[0].id);
  const e = EXAMPLES.find((x) => x.id === id)!;
  return (
    <Section id="agents" tone="content">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[4fr_5fr] lg:gap-16">
        <div className="min-w-0">
          <Intro title="Build the agent you need.">
            An agent is a Markdown file: a role, a task, an engine, the skills it may use and a system prompt. Describe one in a sentence and a light agent
            drafts it for you to edit. Keep your agents in any editor, or in Git.
          </Intro>
          <p className="mt-4 max-w-[60ch] text-[15px] leading-6 text-muted">
            Each agent gets its own face, from a gallery of 24 small robots or your own image, and sees only its own skills.
          </p>
          <LayoutGroup id="creator">
            <div role="tablist" aria-label="Example agents" className="mt-8 flex flex-wrap gap-1 lg:flex-col">
              {EXAMPLES.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="tab"
                  aria-selected={x.id === id}
                  onClick={() => setId(x.id)}
                  className={cn('relative flex h-11 cursor-pointer items-center gap-3 rounded-control px-3 text-[15px] transition-colors', x.id === id ? 'text-ink' : 'text-body hover:text-ink')}
                >
                  {x.id === id && <motion.span aria-hidden layoutId="creator-hl" transition={SLIDE} className="absolute inset-0 rounded-control bg-raised" />}
                  <span className="relative"><Avatar face={x.face} size={24} /></span>
                  <span className="relative">{x.label}</span>
                </button>
              ))}
            </div>
          </LayoutGroup>
        </div>
        <div ref={ref} className="min-w-0 rounded-frame bg-sidebar p-4 shadow-[0_24px_64px_rgb(0_0_0/0.35)] md:p-6">
          <div className="min-h-[560px]">
            <AnimatePresence mode="wait" initial={false}>
              {go && (
                <motion.div key={e.id} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}>
                  <AgentCard e={e} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <p className="mt-4 text-xs text-muted">Example agents. Ark ships ready teams; these are agents you would add yourself.</p>
        </div>
      </div>
    </Section>
  );
}
