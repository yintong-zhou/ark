import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, animate, motion, useInView, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { cn } from '../cn';
import { Icon } from '../Icon';
import { Intro, Section } from '../Section';
import { ENTER, SLIDE, SLOW } from '../motion';

// Usage gauges fill and count up once, when they scroll into view. Then the 5-hour window of Claude Code runs out and
// the thread offers another engine: the same card the app shows.
type Gauge = { label: string; value: number; reset?: string };
type Agent = { name: string; account: string; gauges: Gauge[] } | { name: string; note: string };

function Bar({ g, go }: { g: Gauge; go: boolean }) {
  const reduced = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (n) => `${Math.round(n)}%`);
  useEffect(() => {
    if (!go) return;
    if (reduced) {
      mv.set(g.value);
      return;
    }
    const c = animate(mv, g.value, SLOW);
    return () => c.stop();
  }, [go, reduced, g.value, mv]);
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-body">{g.label}</span>
        <span className="font-mono text-xs text-muted">
          {g.reset && <span className="mr-3">{g.reset}</span>}
          <motion.span className="font-mono text-[13px] text-ink">{text}</motion.span>
        </span>
      </div>
      <div role="meter" aria-label={g.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={g.value} className="mt-2 h-1 overflow-hidden rounded-full bg-raised">
        <motion.div className="h-full w-full rounded-full bg-accent" style={{ originX: 0 }} initial={{ scaleX: 0 }} animate={{ scaleX: go ? g.value / 100 : 0 }} transition={SLOW} />
      </div>
    </div>
  );
}

const EFFORTS = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['low', 'medium', 'high', 'xhigh'] } as const;
const MODEL = { claude: 'sonnet', codex: 'gpt-6-sol' } as const;
const NAME = { claude: 'Claude Code', codex: 'Codex' } as const;
type Engine = keyof typeof EFFORTS;

function Pills<T extends string>({ label, id, value, options, onChange }: { label: string; id: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <LayoutGroup id={id}>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-control bg-rail p-1">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={o === value}
            onClick={() => onChange(o)}
            className={cn('relative h-8 cursor-pointer rounded-detail px-3 text-sm transition-colors', o === value ? 'text-ink' : 'text-muted hover:text-ink')}
          >
            {o === value && <motion.span aria-hidden layoutId={`${id}-hl`} transition={SLIDE} className="absolute inset-0 rounded-detail bg-raised" />}
            <span className="relative">{o}</span>
          </button>
        ))}
      </div>
    </LayoutGroup>
  );
}

function LimitCard() {
  const [engine, setEngine] = useState<Engine>('codex');
  const [effort, setEffort] = useState<string>('high');
  const [done, setDone] = useState(false);
  const pick = (e: Engine) => {
    setEngine(e);
    if (!(EFFORTS[e] as readonly string[]).includes(effort)) setEffort('medium');
  };
  return (
    <div className="rounded-card bg-raised p-4 shadow-[0_8px_24px_rgb(0_0_0/0.35)]">
      <p className="font-heading text-base font-semibold text-ink">Wren reached the Claude Code 5-hour limit</p>
      <p className="mt-1 text-sm text-muted">Resets in 2h 10m. The thread is waiting on you.</p>
      <AnimatePresence mode="wait" initial={false}>
        {done ? (
          <motion.p key="done" className="mt-4 flex items-center gap-2 text-[15px] text-ink" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={ENTER}>
            <Icon name="check" className="text-ink" />Wren continues on {NAME[engine]} ({MODEL[engine]}, {effort} effort).
            <button type="button" onClick={() => setDone(false)} className="ml-2 cursor-pointer text-sm text-muted underline underline-offset-4 hover:text-ink">Pick again</button>
          </motion.p>
        ) : (
          <motion.div key="pick" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={ENTER}>
            <div className="mt-4 grid gap-3">
              <Pills label="Engine" id="engine" value={engine} options={['claude', 'codex'] as const} onChange={pick} />
              <Pills label="Effort" id="effort" value={effort} options={EFFORTS[engine]} onChange={setEffort} />
            </div>
            <p className="mt-4 rounded-control bg-rail p-3 text-sm leading-5 text-body shadow-[inset_0_1px_2px_rgb(0_0_0/0.5)]">
              <span className="text-ink">@wren</span> Wren stopped on Claude Code because of its 5-hour usage limit. You now continue the same work on another model. Read the resume notes Ark sent you, then pick up exactly where the work stopped.
            </p>
            <p className="mt-3 flex items-center gap-2 text-sm text-muted"><Icon name="files" className="text-muted" />Context: resume-wren.md</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button type="button" onClick={() => setDone(true)} className="h-10 cursor-pointer rounded-control bg-accent px-5 text-[15px] font-medium text-rail transition-[filter] hover:brightness-110">
                Continue with {MODEL[engine]}
              </button>
              <button type="button" onClick={() => setDone(true)} className="h-10 cursor-pointer rounded-control bg-sidebar px-5 text-[15px] font-medium text-ink transition-colors hover:bg-rail">Wait for reset</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Usage() {
  const ref = useRef<HTMLDivElement>(null);
  const go = useInView(ref, { once: true, amount: 0.3 });
  const reduced = useReducedMotion();
  const [hit, setHit] = useState(false);
  useEffect(() => {
    if (!go) return;
    const t = window.setTimeout(() => setHit(true), reduced ? 0 : 2200);
    return () => window.clearTimeout(t);
  }, [go, reduced]);

  const AGENTS: Agent[] = [
    {
      name: 'Claude Code',
      account: 'Max plan',
      gauges: [
        { label: 'Context', value: 34 },
        { label: '5-hour window', value: hit ? 100 : 41, reset: 'resets in 2h 10m' },
        { label: 'Weekly window', value: 62, reset: 'resets in 3d 4h' },
      ],
    },
    {
      name: 'Codex',
      account: 'Plus plan',
      gauges: [
        { label: '5-hour window', value: 18, reset: 'resets in 4h 20m' },
        { label: 'Weekly window', value: 35, reset: 'resets in 3d 4h' },
      ],
    },
    { name: 'OpenCode', note: 'Detected. Usage is not tracked yet.' },
  ];

  return (
    <Section id="usage">
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-[4fr_5fr] lg:gap-16">
        <div className="min-w-0">
          <Intro title="See what each agent has left.">
            Context, the 5-hour window and the weekly window, with time to reset, plus the last 7 days and the account each agent is signed in with. Ark only
            reads. It never runs the agents for this and never sends anything anywhere.
          </Intro>
          <h3 className="mt-12 text-2xl">When one runs out, the work goes on.</h3>
          <p className="mt-3 max-w-[56ch] text-[15px] leading-6">
            If an agent hits its 5-hour or weekly limit, the thread stops on a card instead of failing. Pick another engine, model and effort, check the
            prompt Ark prepared, and continue. Ark writes resume notes with the last handoff, the recent messages and the task board, and the new model
            reads them first. A builder moves to Codex only in Full access.
          </p>
        </div>
        <div ref={ref} className="min-w-0 rounded-frame bg-sidebar p-4 md:p-6">
          <ul className="divide-y divide-line">
            {AGENTS.map((a) => (
              <li key={a.name} className="py-6 first:pt-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-lg">{a.name}</h3>
                  <span className="text-sm text-muted">{'account' in a ? a.account : ''}</span>
                </div>
                {'gauges' in a ? (
                  <div className="mt-4 grid gap-5">
                    {a.gauges.map((g) => (
                      <Bar key={g.label} g={g} go={go} />
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-muted">{a.note}</p>
                )}
              </li>
            ))}
          </ul>
          <AnimatePresence>
            {hit && (
              <motion.div key="limit" className="overflow-hidden" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
                <div className="pt-6">
                  <LimitCard />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <p className="mt-6 text-xs text-muted">Example figures and models.</p>
        </div>
      </div>
    </Section>
  );
}
