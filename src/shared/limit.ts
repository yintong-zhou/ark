import type { EngineId } from './agent-file';
import type { UsageWindow } from './types';

/** Text an engine sends when the account's 5-hour or weekly window refused the turn. */
const LIMIT_TEXT = /hit your (usage )?limit|usage limit|limit reached|limit will reset|out of (usage|credits)/i;

export function isLimitText(text: string | undefined): boolean {
  return !!text && LIMIT_TEXT.test(text);
}

/** The fullest live window: the one that most likely refused the turn. */
export function fullestWindow(ws: (UsageWindow | undefined)[], nowSec = Date.now() / 1000): UsageWindow | undefined {
  return ws.filter((w): w is UsageWindow => !!w && w.resetsAt > nowSec).sort((a, b) => b.usedPct - a.usedPct || b.minutes - a.minutes)[0];
}

/** Effort levels each engine accepts for a session. */
// ponytail: fixed lists; read Codex's per-model supportedReasoningEfforts if a model rejects one of these.
export const EFFORTS: Record<EngineId, readonly string[]> = {
  openrouter: [],
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high', 'xhigh'],
};

export const ENGINE_LABEL: Record<EngineId, string> = { claude: 'Claude Code', codex: 'Codex', openrouter: 'OpenRouter' };

/** A turn the account's usage window refused: the thread offers another engine or model instead of a plain failure. */
export class LimitError extends Error {
  constructor(message: string, readonly engine: EngineId, readonly window?: UsageWindow) {
    super(message);
  }
}

/** "5-hour" or "weekly", from a window's length. */
export function windowLabel(w: UsageWindow | undefined): string | undefined {
  return !w ? undefined : w.minutes <= 300 ? '5-hour' : 'weekly';
}

/** What the user picks on the limit card. */
export type LimitChoice = { engine: EngineId; model: string; effort: string };

export function validChoice(v: unknown): LimitChoice | undefined {
  const o = v as Partial<LimitChoice> | null;
  if (!o || (o.engine !== 'claude' && o.engine !== 'codex')) return undefined;
  if (typeof o.model !== 'string' || !/^[\w.:-]{1,80}$/.test(o.model)) return undefined;
  if (typeof o.effort !== 'string' || !EFFORTS[o.engine].includes(o.effort)) return undefined;
  return { engine: o.engine, model: o.model, effort: o.effort };
}

/** The ready-made prompt that hands the blocked work to the next model; the user can edit it on the card. */
export function resumePrompt(o: { agent: string; name: string; engine: EngineId; window?: string }): string {
  const why = o.window ? `its ${o.window} usage limit` : 'its usage limit';
  return `@${o.agent} ${o.name} stopped on ${ENGINE_LABEL[o.engine]} because of ${why}. You now continue the same work on another model. ` +
    'Read the resume notes Ark sent you (the handoff, the recent messages and the task board), then pick up exactly where the work stopped. ' +
    'Do not redo finished steps; if something is unclear, say what you need.';
}
