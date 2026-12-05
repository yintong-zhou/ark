// Quality per token: what each build phase of the current cycle cost, and how well it went (rounds sent back, review
// findings, failed check runs). Pure: the Team panel and the build summary read the same numbers.
import { estimateUsd, formatUsd } from './pricing';
import type { Build, ThreadMessage } from './thread';
import type { TokenCount } from './types';

export type SizeName = 'minor' | 'normal' | 'major';
export type Outcome = 'done' | 'blocked' | 'running' | 'pending';
export type Spend = { tokens: number; usd: number; unpriced: boolean }; // usd sums the priced models only
export type PhaseReport = Spend & { title: string; size: SizeName; builder?: string; rounds: number; findings: number; failedChecks: number; outcome: Outcome };
export type QualityReport = {
  phases: PhaseReport[];
  planning: Spend;   // turns under no phase marker: the team, the planning and the Head of Staff between phases
  earlier: Spend;    // turns under an earlier build cycle's phases, its summary and follow-ups
  after: Spend;      // turns after this cycle's summary started: the summary and the user's follow-ups
  total: Spend;
  firstPass: { passed: number; done: number }; // done phases never sent back
  perDone?: number;  // tokens per done phase
  bySize: Partial<Record<SizeName, { phases: number; tokens: number; passed: number; done: number }>>;
  flags: string[];
};

const empty = (): Spend => ({ tokens: 0, usd: 0, unpriced: false });
const add = (s: Spend, model: string, t: TokenCount) => {
  s.tokens += t.input + t.output; // input holds the cache reads
  const usd = estimateUsd(model, t);
  if (usd === undefined) s.unpriced = true;
  else s.usd += usd;
};

/** Undefined before the build starts. Agent messages go to the phase whose marker came last in this cycle. */
export function qualityReport(messages: ThreadMessage[], build: Build | undefined): QualityReport | undefined {
  if (!build) return undefined;
  const cycle = build.cycle ?? 1;
  const phases: PhaseReport[] = build.phases.map((p, i) => ({
    ...empty(), title: p.title, size: p.size ?? 'normal', ...(p.builder && { builder: p.builder }),
    rounds: p.rounds, findings: p.notes, failedChecks: p.failedChecks ?? 0,
    outcome: p.step === 'done' ? 'done' : p.step === 'blocked' ? 'blocked' : i === build.current ? 'running' : i < build.current ? 'done' : 'pending',
  }));
  const planning = empty();
  const earlier = empty();
  const after = empty();
  const total = empty();
  let current: number | 'earlier' | undefined; // the phase whose marker came last, or an earlier cycle's
  for (const m of messages) {
    if (m.kind === 'phase') current = (m.cycle ?? 1) === cycle ? m.index : 'earlier';
    if (m.kind !== 'agent') continue;
    const bucket = build.summaryAt !== undefined && m.seq > build.summaryAt ? after
      : current === 'earlier' ? earlier
      : current !== undefined && phases[current] ? phases[current] : planning;
    add(bucket, m.model, m.tokens);
    add(total, m.model, m.tokens);
  }

  const done = phases.filter((p) => p.outcome === 'done');
  const passed = done.filter((p) => p.rounds === 0).length;
  const bySize: QualityReport['bySize'] = {};
  for (const p of phases) {
    const s = (bySize[p.size] ??= { phases: 0, tokens: 0, passed: 0, done: 0 });
    s.phases += 1;
    s.tokens += p.tokens;
    if (p.outcome === 'done') { s.done += 1; if (p.rounds === 0) s.passed += 1; }
  }

  const flags: string[] = [];
  for (const p of phases) {
    if (p.size === 'minor' && p.rounds > 0) flags.push(`"${p.title}" was sized minor but was sent back ${p.rounds} time${p.rounds > 1 ? 's' : ''}: a normal size would have fit.`);
    if (p.size === 'major' && p.outcome === 'done' && p.rounds === 0 && p.findings === 0) flags.push(`"${p.title}" was sized major and passed first time with no findings: a normal size may have been enough.`);
  }
  // this cycle only: earlier cycles and the summary are neither planning nor phase work
  const cycleTokens = planning.tokens + phases.reduce((n, p) => n + p.tokens, 0);
  if (cycleTokens > 0 && planning.tokens / cycleTokens > 0.5) flags.push(`Planning and coordination used ${Math.round((planning.tokens / cycleTokens) * 100)}% of this cycle's tokens.`);

  return {
    phases, planning, earlier, after, total, firstPass: { passed, done: done.length },
    ...(done.length && { perDone: Math.round(phases.reduce((n, p) => n + (p.outcome === 'done' ? p.tokens : 0), 0) / done.length) }),
    bySize, flags,
  };
}

const count = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
/** "12.3K tokens, ~$0.42" ("+" when a model has no price; no cost when none has). */
export function spendText(s: Spend): string {
  const usd = s.usd > 0 ? `, ~${formatUsd(s.usd)}${s.unpriced ? '+' : ''}` : '';
  return `${count.format(s.tokens)} tokens${usd}`;
}

/** The report as plain lines, for the Head of Staff's build summary. */
export function qualityLines(r: QualityReport, names: Record<string, string> = {}): string[] {
  return [
    ...r.phases.map((p) => `${p.title} [${p.size}${p.builder ? `, ${names[p.builder] ?? p.builder}` : ''}]: ${spendText(p)}; ${p.outcome}, sent back ${p.rounds}, ${p.findings} findings, ${p.failedChecks} failed check runs`),
    `Planning and coordination: ${spendText(r.planning)}`,
    ...(r.earlier.tokens ? [`Earlier build cycles: ${spendText(r.earlier)}`] : []),
    ...(r.after.tokens ? [`Summary and follow-ups: ${spendText(r.after)}`] : []),
    `Total: ${spendText(r.total)}; first pass ${r.firstPass.passed}/${r.firstPass.done} done phases${r.perDone !== undefined ? `; ${count.format(r.perDone)} tokens per done phase` : ''}`,
    ...r.flags,
  ];
}
