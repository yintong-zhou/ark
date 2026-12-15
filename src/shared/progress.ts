import { cyclePhases } from './thread-view';
import type { Thread } from './thread';

export type Progress = { done: number; total: number; pct: number; label: string };

/**
 * How far the thread is. A running build counts its phases (Ark moves them, so they never lag); otherwise the board's
 * cards count, with the one in progress as half. A finished build with no board is complete. Nothing to measure: none.
 */
export function threadProgress(t: Thread): Progress | undefined {
  const requirements = t.phase === 'build' || t.phase === 'done' ? t.build?.execution?.requirements.filter((r) => r.status !== 'superseded') : undefined;
  if (requirements?.length) {
    const done = requirements.filter((r) => r.status === 'verified').length;
    return { done, total: requirements.length, pct: Math.round(100 * done / requirements.length), label: `${done} of ${requirements.length} requirements verified` };
  }
  const phases = t.phase === 'build' ? cyclePhases(t.build, t.build?.cycle) : undefined;
  if (phases?.length) {
    const done = phases.filter((p) => p.step === 'done').length;
    return { done, total: phases.length, pct: Math.round((100 * (done + (done < phases.length ? 0.5 : 0))) / phases.length), label: `${done} of ${phases.length} phases built` };
  }
  const tasks = t.tasks ?? [];
  if (tasks.length) {
    const done = tasks.filter((x) => x.status === 'done').length;
    const doing = tasks.filter((x) => x.status === 'doing').length;
    return { done, total: tasks.length, pct: Math.round((100 * (done + doing / 2)) / tasks.length), label: `${done} of ${tasks.length} tasks done` };
  }
  if (t.phase === 'done' && t.build) return { done: 1, total: 1, pct: 100, label: 'Build finished' };
  return undefined;
}
