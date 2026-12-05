import { useRef, type ReactNode } from 'react';
import { motion, motionValue, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { Avatar } from '../Avatar';
import { Icon } from '../Icon';
import { Intro } from '../Section';

// One request, followed from the first word to the merge. The section is pinned and the scroll is the timeline:
// every figure below is driven by how far the reader has scrolled, so the film runs forward and backward.

type P = MotionValue<number>;
const win = (p: P, a: number, b: number) => useTransform(p, [a, b], [0, 1], { clamp: true });
const full = motionValue(1);

const REQUEST = 'Write our autumn newsletter and a short LinkedIn post. Same offer in both: 15% off for returning customers.';

function Shell({ children }: { children: ReactNode }) {
  return <div className="absolute inset-0 flex flex-col justify-center gap-4 p-4 md:p-8">{children}</div>;
}

function Request({ a }: { a: P }) {
  const count = useTransform(a, [0.05, 0.8], [0, REQUEST.length], { clamp: true });
  const text = useTransform(count, (v) => REQUEST.slice(0, Math.round(v)));
  const send = useTransform(a, [0.8, 0.92], [0.35, 1], { clamp: true });
  return (
    <Shell>
      <p className="text-xs tracking-[0.04em] text-muted">New thread in marketing</p>
      <div className="rounded-frame bg-sidebar p-4 shadow-[inset_0_1px_2px_rgb(0_0_0/0.35)]">
        <p className="min-h-[7.5rem] text-[17px] leading-7 text-ink md:min-h-[6rem]">
          <motion.span>{text}</motion.span>
          <span aria-hidden className="ml-0.5 inline-block h-5 w-0.5 translate-y-1 bg-body" />
        </p>
        <div className="mt-3 flex items-center gap-2">
          <span className="rounded-full bg-raised px-3 py-1 text-sm text-body">Approve for me</span>
          <motion.span style={{ opacity: send }} className="ml-auto inline-flex h-9 items-center rounded-control bg-accent px-4 text-sm font-medium text-rail">Send</motion.span>
        </div>
      </div>
    </Shell>
  );
}

const CREW = [
  { face: 'face-04', name: 'Maya', role: 'Plans', from: [-140, 70] },
  { face: 'face-05', name: 'Quill', role: 'Writes the brief', from: [90, -50] },
  { face: 'face-02', name: 'Wren', role: 'Writes the copy', from: [-70, 110] },
  { face: 'face-07', name: 'Radar', role: 'Checks search', from: [150, 60] },
  { face: 'face-06', name: 'Aegis', role: 'Checks the claims', from: [-110, -30] },
];

function Crew({ a, i }: { a: P; i: number }) {
  const c = CREW[i];
  const t = win(a, 0.12 + i * 0.1, 0.4 + i * 0.1);
  const x = useTransform(t, [0, 1], [c.from[0], 0]);
  const y = useTransform(t, [0, 1], [c.from[1], 0]);
  const scale = useTransform(t, [0, 1], [0.5, 1]);
  return (
    <motion.li style={{ x, y, scale, opacity: t }} className="flex items-center gap-3 rounded-card bg-raised p-3">
      <Avatar face={c.face} size={36} />
      <div className="min-w-0">
        <p className="text-[15px] text-ink">{c.name}</p>
        <p className="truncate text-xs text-muted">{c.role}</p>
      </div>
    </motion.li>
  );
}

function Team({ a }: { a: P }) {
  const head = win(a, 0, 0.14);
  const line = win(a, 0.08, 0.3);
  return (
    <Shell>
      <motion.div style={{ opacity: head, y: useTransform(head, [0, 1], [12, 0]) }} className="flex items-center gap-3 self-center">
        <Avatar face="face-head" size={48} />
        <div>
          <p className="font-heading text-base font-semibold text-ink">Head of Staff</p>
          <p className="text-xs text-muted">Proposes the team, with a reason for each agent</p>
        </div>
      </motion.div>
      <motion.span aria-hidden style={{ scaleY: line }} className="h-8 w-px origin-top self-center bg-body/40" />
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {CREW.map((_, i) => (
          <Crew key={i} a={a} i={i} />
        ))}
      </ul>
    </Shell>
  );
}

function Say({ a, from, face, name, children, ask }: { a: P; from: number; face: string; name: string; children: ReactNode; ask?: boolean }) {
  const t = win(a, from, from + 0.18);
  const y = useTransform(t, [0, 1], [18, 0]);
  const bar = win(a, 0.78, 0.92);
  return (
    <motion.div style={{ opacity: t, y }} className="relative flex gap-3 pl-3">
      {ask && <motion.span aria-hidden style={{ scaleY: bar }} className="absolute inset-y-0 left-0 w-0.5 origin-top rounded-full bg-accent" />}
      <Avatar face={face} size={36} />
      <div className="min-w-0">
        <p className="text-[15px] text-ink">{name}</p>
        <p className="text-[15px] leading-6 text-body">{children}</p>
        {ask && <motion.span style={{ opacity: bar }} className="mt-2 inline-block rounded-full bg-raised px-3 py-0.5 text-xs text-ink">Your turn</motion.span>}
      </div>
    </motion.div>
  );
}

function Plan({ a }: { a: P }) {
  return (
    <Shell>
      <Say a={a} from={0.04} face="face-04" name="Maya">One offer, two formats. The newsletter leads with the discount, the post leads with a customer story.</Say>
      <Say a={a} from={0.3} face="face-06" name="Aegis">I will check the offer wording and the sponsorship line before anything goes out.</Say>
      <Say a={a} from={0.56} face="face-02" name="Wren" ask>
        <span className="rounded-detail bg-raised px-1 text-ink">@you</span> The brief says the offer ends on the 30th, the shop page says the 31st. Which date do we print?
      </Say>
    </Shell>
  );
}

function FileRow({ a, name, from }: { a: P; name: string; from: number }) {
  const t = win(a, from, from + 0.28);
  const done = win(a, from + 0.26, from + 0.32);
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2">
      <span className="font-mono text-[13px] text-ink">{name}</span>
      <motion.span style={{ opacity: done }} className="text-xs text-muted">A</motion.span>
      <span className="col-span-2 block h-1.5 overflow-hidden rounded-full bg-raised">
        <motion.span style={{ scaleX: t }} className="block h-full origin-left rounded-full bg-body" />
      </span>
    </li>
  );
}

function Review({ a, label, from }: { a: P; label: string; from: number }) {
  const t = win(a, from, from + 0.1);
  const scale = useTransform(t, [0, 1], [0.4, 1]);
  return (
    <li className="flex items-center gap-3 text-[15px] text-body">
      <motion.span style={{ opacity: t, scale }} className="grid size-6 place-items-center rounded-full bg-raised"><Icon name="check" className="text-ink" /></motion.span>
      {label}
    </li>
  );
}

function Build({ a }: { a: P }) {
  return (
    <Shell>
      <p className="flex items-center gap-2 text-sm text-body"><Icon name="branch" />ark/autumn-newsletter-3f2a</p>
      <ul className="grid gap-4 rounded-card bg-sidebar p-4">
        <FileRow a={a} name="newsletter.md" from={0.04} />
        <FileRow a={a} name="linkedin-post.md" from={0.22} />
        <FileRow a={a} name="subject-lines.csv" from={0.4} />
      </ul>
      <ul className="grid gap-3">
        <Review a={a} label="Brand review - Iris" from={0.72} />
        <Review a={a} label="Risk review - Aegis" from={0.84} />
      </ul>
    </Shell>
  );
}

function Merge({ a }: { a: P }) {
  const t = win(a, 0, 0.35);
  const lines = win(a, 0.3, 0.7);
  const button = win(a, 0.65, 0.9);
  return (
    <Shell>
      <motion.div style={{ opacity: t, y: useTransform(t, [0, 1], [24, 0]), scale: useTransform(t, [0, 1], [0.94, 1]) }} className="rounded-card bg-raised p-5 shadow-[0_8px_24px_rgb(0_0_0/0.35)]">
        <p className="font-heading text-xl font-semibold text-ink">Autumn newsletter is ready</p>
        <motion.ul style={{ opacity: lines }} className="mt-4 grid gap-1 text-[15px] text-body">
          <li>3 files written, on their own branch</li>
          <li>2 reviews passed</li>
          <li>Nothing was sent or published</li>
        </motion.ul>
        <motion.span style={{ opacity: button, scale: useTransform(button, [0, 1], [0.9, 1]) }} className="mt-5 inline-flex h-10 items-center rounded-control bg-accent px-5 text-[15px] font-medium text-rail">Merge into main</motion.span>
      </motion.div>
    </Shell>
  );
}

const ACTS: { title: string; text: string; Visual: (props: { a: P }) => ReactNode }[] = [
  { title: 'Describe the job.', text: 'Say what you need in plain words, with files or images if they help. A newsletter, a contract check or a new feature: the thread starts the same way.', Visual: Request },
  { title: 'The Head of Staff builds the team.', text: 'It reads your request and proposes agents from your catalog, with a one-line reason for each. In Approve for me, the team starts at once.', Visual: Team },
  { title: 'They plan with you.', text: 'One agent speaks at a time. When a decision is yours, the thread stops and tags you, and nobody carries on without your answer.', Visual: Plan },
  { title: 'They build in isolation.', text: 'Builders write the deliverables as files in a Git worktree on their own branch, so your project folder stays untouched. Reviewers check every phase.', Visual: Build },
  { title: 'You decide.', text: 'Nothing is sent, published or paid by an agent. You read the result and merge when you are ready.', Visual: Merge },
];
const N = ACTS.length;

function Layer({ p, i, className = '', rise = false, children }: { p: P; i: number; className?: string; rise?: boolean; children: ReactNode }) {
  const s = i / N;
  const e = (i + 1) / N;
  // Scroll-linked ranges must stay inside 0..1, so the first act is lit from the start and the last stays lit to the end.
  const first = i === 0;
  const last = i === N - 1;
  const input = [first ? 0 : s - 0.025, first ? 0 : s + 0.025, last ? 1 : e - 0.025, last ? 1 : e + 0.025];
  const opacity = useTransform(p, input, [first ? 1 : 0, 1, 1, last ? 1 : 0]);
  const y = useTransform(p, input, rise ? [first ? 0 : 28, 0, 0, last ? 0 : -28] : [0, 0, 0, 0]);
  return (
    <motion.div style={{ opacity, y }} className={className}>
      {children}
    </motion.div>
  );
}

function Act({ p, i }: { p: P; i: number }) {
  const { Visual } = ACTS[i];
  const a = useTransform(p, [i / N, (i + 1) / N], [0, 1], { clamp: true });
  return (
    <Layer p={p} i={i} className="pointer-events-none absolute inset-0">
      <Visual a={a} />
    </Layer>
  );
}

function Dot({ p, i }: { p: P; i: number }) {
  const from = i === 0 ? 0 : i / N - 0.01;
  const on = useTransform(p, [from, from + 0.03], [i === 0 ? 1 : 0.25, 1], { clamp: true });
  return <motion.span aria-hidden style={{ opacity: on }} className="block size-2 rounded-full bg-ink" />;
}

export function Film() {
  const ref = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start start', 'end end'] });

  if (reduced) {
    return (
      <section id="how" className="border-t border-line bg-rail py-16 md:py-[104px]">
        <div className="mx-auto w-full max-w-[1200px] px-4 md:px-6">
          <Intro title="One request, from the first word to the merge.">Follow a single thread through the five steps every piece of work goes through.</Intro>
          <ol className="mt-12 grid gap-12">
            {ACTS.map(({ title, text, Visual }) => (
              <li key={title} className="grid gap-6 lg:grid-cols-[4fr_6fr] lg:gap-12">
                <div>
                  <h3 className="text-2xl">{title}</h3>
                  <p className="mt-3 max-w-[44ch] text-[17px] leading-7">{text}</p>
                </div>
                <div className="relative h-[400px] overflow-hidden rounded-frame border border-body/15 bg-content">
                  <Visual a={full} />
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    );
  }

  return (
    <section ref={ref} id="how" aria-label="How a thread works" className="relative scroll-mt-14 border-t border-line bg-rail" style={{ height: `${N * 90 + 100}svh` }}>
      <div className="sticky top-14 flex h-[calc(100svh-3.5rem)] items-center">
        <div className="mx-auto grid h-full w-full max-w-[1200px] grid-rows-[auto_minmax(0,1fr)] gap-6 py-4 lg:h-auto lg:py-0 px-4 md:px-6 lg:grid-cols-[4fr_6fr] lg:grid-rows-1 lg:gap-14">
          <div className="flex gap-5 self-center">
            <div aria-hidden className="flex flex-col justify-center gap-3">
              {ACTS.map((_, i) => (
                <Dot key={i} p={p} i={i} />
              ))}
            </div>
            <div className="relative h-[11rem] flex-1 md:h-[13rem]">
              {ACTS.map((act, i) => (
                <div key={act.title} className="absolute inset-0 flex items-center">
                  <Layer p={p} i={i} rise className="w-full">
                    <h2 className="text-[clamp(1.75rem,3.4vw,2.75rem)] leading-[1.1] tracking-[-0.015em]">{act.title}</h2>
                    <p className="mt-3 max-w-[44ch] text-base leading-6 md:text-[17px] md:leading-7">{act.text}</p>
                  </Layer>
                </div>
              ))}
            </div>
          </div>
          <div className="relative min-h-0 overflow-hidden rounded-frame border border-body/15 bg-content shadow-[0_24px_64px_rgb(0_0_0/0.45)] lg:h-[560px]">
            {ACTS.map((_, i) => (
              <Act key={i} p={p} i={i} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
