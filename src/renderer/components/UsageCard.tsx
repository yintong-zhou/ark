import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AgentStatus, UsageState, UsageWindow, ViewMode } from '@shared/types';
import { formatDuration, shownPct, windowView, type UsageMode } from '@shared/usage-math';
import { AGENT_NAME, type Navigate } from '../agents';
import { useOverlay } from '../browser/overlay';
import { Tween } from '../motion';
import { Bar } from './Bar';
import { Choice } from './Choice';
import { ChevronIcon, RefreshIcon, SortIcon } from './Icons';
import { EngineLogo } from './Logos';
import { ICON_BUTTON, LINK } from './ui';

const WIDTH = 360;
const ROW = 'flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-raised/60 focus-visible:bg-raised/60 focus:outline-none';

type Props = {
  state: UsageState | null;
  now: number;
  refresh: () => Promise<void>;
  mode: UsageMode;
  onMode: (m: UsageMode) => void;
  /** The status bar button the card rises from. */
  anchor: DOMRect;
  onNavigate: Navigate;
  onClose: () => void;
};

/** The usage card above the status bar: every agent's limits, the used/left switch, refresh, and the way to the full screens. */
export function UsageCard({ state, now, refresh, mode, onMode, anchor, onNavigate, onClose }: Props) {
  useOverlay();
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ViewMode>('detailed');
  const [refreshing, setRefreshing] = useState(false);
  const agents = state?.agents.filter((a) => a.installed) ?? [];

  // the same view setting as Settings and the Usage screen
  useEffect(() => {
    window.ark.settings.getView().then(setView).catch(() => {});
  }, []);
  useEffect(() => {
    const previous = document.activeElement;
    const card = ref.current;
    // a press on the status bar button is the button's own toggle, not an outside click
    const outside = (e: MouseEvent) => !card?.contains(e.target as Node) && !(e.target as Element).closest('[data-usage-trigger]') && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    card?.querySelector<HTMLElement>('button')?.focus();
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
      if ((card?.contains(document.activeElement) || document.activeElement === document.body) && previous instanceof HTMLElement) previous.focus();
    };
  }, [onClose]);

  const onRefresh = async () => {
    if (refreshing) return; // not disabled: a disabled button would drop the focus and the card with it
    setRefreshing(true);
    await refresh().finally(() => setRefreshing(false));
  };
  const pickView = (v: ViewMode) => {
    setView(v);
    void window.ark.settings.setView(v);
  };
  const go = (screen: Parameters<Navigate>[0]) => () => {
    onClose();
    onNavigate(screen);
  };

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label="Usage"
      style={{ left: Math.max(8, Math.min(anchor.left, window.innerWidth - WIDTH - 8)), bottom: window.innerHeight - anchor.top + 8, width: WIDTH, maxHeight: anchor.top - 16, transformOrigin: 'bottom left' }}
      className="surface-floating arrive no-drag fixed z-50 flex max-w-[calc(100vw-16px)] flex-col overflow-y-auto rounded-md bg-sidebar"
    >
      <div className="flex items-center gap-1 px-2 pt-2">
        <h2 className="text-body">Usage</h2>
        <span className="text-muted">· all agents</span>
        <button onClick={() => void onRefresh()} aria-busy={refreshing} aria-label="Refresh usage" title="Refresh usage" className={`${ICON_BUTTON} [&_svg]:size-2 ${refreshing ? 'opacity-40' : ''}`}>
          <RefreshIcon />
        </button>
        <button
          onClick={() => onMode(mode === 'used' ? 'left' : 'used')}
          aria-label={mode === 'used' ? 'Showing used, switch to left' : 'Showing left, switch to used'}
          className={`${LINK} ml-auto flex items-center gap-0.5 px-1`}
        >
          <span>{mode === 'used' ? 'Used' : 'Left'}</span>
          <SortIcon />
        </button>
      </div>
      <div className="px-2 py-1">
        <Choice fill label="Usage view" value={view} options={[['detailed', 'Detailed'], ['compact', 'Compact']]} onPick={pickView} />
      </div>
      <div className="flex flex-col border-t border-divider">
        {state === null && <p className="px-2 py-1.5 text-muted">Looking for agents on this machine.</p>}
        {state !== null && agents.length === 0 && <p className="px-2 py-1.5 text-muted">No agents found.</p>}
        {agents.map((a) => (
          <button key={a.id} onClick={go({ name: 'agent', id: a.id })} className={ROW}>
            <EngineLogo id={a.id} size={20} />
            <AgentLine a={a} now={now} mode={mode} detailed={view === 'detailed'} />
            <span aria-hidden className="shrink-0 -rotate-90 text-muted"><ChevronIcon /></span>
          </button>
        ))}
      </div>
      <div className="flex flex-col border-t border-divider">
        <button onClick={go({ name: 'usage' })} className={ROW}>
          <span className="flex-1">Usage details &amp; history</span>
          <span aria-hidden className="shrink-0 -rotate-90 text-muted"><ChevronIcon /></span>
        </button>
        <button onClick={go({ name: 'integrations' })} className={ROW}>
          <span className="flex-1">Manage accounts</span>
          <span aria-hidden className="shrink-0 -rotate-90 text-muted"><ChevronIcon /></span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** Name and plan, when the 5-hour window resets, and the two windows (as bars when detailed, as text when compact). */
function AgentLine({ a, now, mode, detailed }: { a: AgentStatus; now: number; mode: UsageMode; detailed: boolean }) {
  const five = windowView(a.fiveHour, now);
  const week = windowView(a.weekly, now);
  const next = five.kind === 'live' ? five : week.kind === 'live' ? week : undefined;
  const hasWindows = a.account?.method !== 'apiKey' && (a.fiveHour || a.weekly);
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex flex-wrap items-baseline gap-x-1">
        <span className="text-secondary">{AGENT_NAME[a.id]}</span>
        {a.account?.plan && <span className="capitalize text-muted">· {a.account.plan}</span>}
        {hasWindows && next && <span className="text-meta text-muted">Resets in {formatDuration(next.resetIn)}</span>}
      </span>
      {!hasWindows ? (
        <span className="text-meta text-muted">{a.account?.method === 'apiKey' ? 'API key, no usage windows' : 'No usage data yet'}</span>
      ) : (
        <span className="flex gap-3">
          <Meter label="5h" w={a.fiveHour} now={now} mode={mode} bar={detailed} />
          <Meter label="wk" w={a.weekly} now={now} mode={mode} bar={detailed} />
        </span>
      )}
    </span>
  );
}

function Meter({ label, w, now, mode, bar }: { label: string; w?: UsageWindow; now: number; mode: UsageMode; bar: boolean }) {
  const v = windowView(w, now);
  const pct = v.kind === 'live' ? shownPct(v.pct, mode) : undefined;
  return (
    <span className="flex items-center gap-1 text-meta tabular-nums">
      <span className="text-muted">{label}</span>
      {bar && <Bar label={label === '5h' ? '5 hours' : 'Week'} pct={pct} />}
      <span className="min-w-4 text-secondary">{pct === undefined ? (v.kind === 'reset' ? 'reset' : '-') : <><Tween value={pct} />%</>}</span>
    </span>
  );
}
