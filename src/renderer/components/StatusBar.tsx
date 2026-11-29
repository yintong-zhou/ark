import { useState } from 'react';
import type { AgentStatus, UsageState, UsageWindow } from '@shared/types';
import { formatDuration, shownPct, staleAge, windowView, type UsageMode } from '@shared/usage-math';
import type { Navigate } from '../agents';
import { Bar } from './Bar';
import { ClockIcon, RefreshIcon } from './Icons';
import { EngineLogo } from './Logos';
import { UsageCard } from './UsageCard';
import { Tween } from '../motion';

const MODE_KEY = 'ark-usage-mode';
const readMode = (): UsageMode => {
  try {
    return localStorage.getItem(MODE_KEY) === 'left' ? 'left' : 'used';
  } catch {
    return 'used';
  }
};

/**
 * The always-visible bottom strip: "Used", then for each agent its mark, the 5-hour bar, and the
 * 5-hour and weekly readings (percent used, time to reset). A button on the left refreshes them; the readings
 * open the usage card.
 */
export function StatusBar({ state, now, refresh, onNavigate }: { state: UsageState | null; now: number; refresh: () => Promise<void>; onNavigate: Navigate }) {
  const [refreshing, setRefreshing] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null); // where the card rises from, while it is open
  const [mode, setMode] = useState<UsageMode>(readMode);
  const pickMode = (m: UsageMode) => {
    setMode(m);
    try { localStorage.setItem(MODE_KEY, m); } catch { /* remembered only when storage works */ }
  };
  const agents = state?.agents.filter((a) => a.installed) ?? [];
  const onRefresh = async () => {
    setRefreshing(true);
    await refresh().finally(() => setRefreshing(false));
  };
  return (
    <footer className="flex h-4 shrink-0 items-center gap-3 border-t border-divider bg-primary px-2 text-meta text-muted">
      <button
        onClick={onRefresh}
        disabled={refreshing}
        aria-label="Refresh usage"
        title="Refresh usage"
        className="flex size-3 items-center justify-center rounded-xs hover:text-secondary [&_svg]:size-2"
      >
        <RefreshIcon />
      </button>
      <button
        data-usage-trigger
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        aria-label="Usage details"
        className="flex h-full items-center gap-3 rounded-xs px-1 hover:text-secondary"
      >
        <span>{mode === 'used' ? 'Used' : 'Left'}</span>
        {agents.map((a) => (
          <AgentUsage key={a.id} a={a} state={state} now={now} mode={mode} />
        ))}
      </button>
      {anchor && <UsageCard state={state} now={now} refresh={refresh} mode={mode} onMode={pickMode} anchor={anchor} onNavigate={onNavigate} onClose={() => setAnchor(null)} />}
    </footer>
  );
}

function AgentUsage({ a, state, now, mode }: { a: AgentStatus; state: UsageState | null; now: number; mode: UsageMode }) {
  const five = windowView(a.fiveHour, now);
  const age = staleAge(a.updatedAt, now);
  const sessions = state?.sessions.filter((s) => s.agent === a.id) ?? [];
  return (
    <span className="flex items-center gap-1" title={a.id === 'claude' ? 'Claude Code' : a.id === 'codex' ? 'Codex' : 'OpenCode'}>
      <EngineLogo id={a.id} />
      {a.account?.method === 'apiKey' ? (
        <ApiKeyTotals tokens={sum(sessions.map((s) => s.tokens))} cost={sum(sessions.map((s) => s.costUsd))} />
      ) : (
        <>
          <Bar label="5 hours" wide pct={five.kind === 'live' ? shownPct(five.pct, mode) : undefined} />
          <Reading title="5-hour window" w={a.fiveHour} now={now} mode={mode} />
          <span aria-hidden className="h-1.5 w-px bg-divider" />
          <Reading title="Weekly window" w={a.weekly} now={now} mode={mode} />
          {age && <span className="flex items-center gap-0.5 text-muted" title={`Reading from ${age} ago`}><ClockIcon />{age}</span>}
        </>
      )}
    </span>
  );
}

/** One window as "50% 3h 23m": how much is used (or left), and how long until it resets. */
function Reading({ title, w, now, mode }: { title: string; w?: UsageWindow; now: number; mode: UsageMode }) {
  const v = windowView(w, now);
  return (
    <span title={title} className="flex gap-0.5 tabular-nums">
      {v.kind === 'live' ? (
        <>
          <span className="text-secondary"><Tween value={shownPct(v.pct, mode)} />%</span>
          <span>{formatDuration(v.resetIn)}</span>
        </>
      ) : (
        <span>{v.kind === 'reset' ? 'reset' : '-'}</span>
      )}
    </span>
  );
}

const sum = (xs: (number | undefined)[]) => xs.reduce<number | undefined>((t, x) => (x === undefined ? t : (t ?? 0) + x), undefined);

export function ApiKeyTotals({ tokens, cost }: { tokens?: number; cost?: number }) {
  return (
    <span className="flex gap-1">
      {tokens !== undefined && <span>{tokens.toLocaleString('en-US')} tokens</span>}
      {cost !== undefined && <span>${cost.toFixed(2)}</span>}
      {tokens === undefined && cost === undefined && <span>API key</span>}
    </span>
  );
}
