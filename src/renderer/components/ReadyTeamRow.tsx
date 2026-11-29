import { useState } from 'react';
import type { TeamInfo } from '@shared/types';
import { ChevronIcon } from './Icons';
import { BUTTON, LINK } from './ui';

type Props = {
  team: TeamInfo;
  busy: boolean;
  confirming: boolean;
  onAdd(): void;
  onUpdate(): void;
  onUse(agentId: string): void;
};

/** One template team: add or update all of it, or open any single agent in the form. */
export function ReadyTeamRow({ team, busy, confirming, onAdd, onUpdate, onUse }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col border-t border-divider">
      <div className="flex flex-wrap items-start gap-1 py-1">
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={`${LINK} flex min-h-4 items-center gap-1 text-left`}>
            <span aria-hidden className={open ? '' : '-rotate-90'}><ChevronIcon /></span>
            <span className="head">{team.name}</span>
            <span className="text-meta text-muted">{team.count} agents</span>
          </button>
          <p className="text-muted">{team.description}</p>
          {confirming && <p className="text-meta text-muted">Your edits to these profiles will be lost.</p>}
        </div>
        {team.present < team.count && <button type="button" onClick={onAdd} disabled={busy} className={BUTTON}>{team.present ? 'Add missing agents' : 'Add team'}</button>}
        {team.present > 0 && <button type="button" data-team-confirm={team.id} onClick={onUpdate} disabled={busy} className={BUTTON}>{confirming ? `Replace ${team.present} profiles` : 'Update team'}</button>}
      </div>
      {open && (
        <ul className="flex flex-col pl-3">
          {team.agents.map((a) => (
            <li key={a.id} className="flex items-start gap-1 border-t border-divider py-1">
              <div className="min-w-0 flex-1">
                <p className="text-secondary">{a.name}</p>
                <p className="line-clamp-2 max-w-[65ch] text-meta text-muted">{a.description}</p>
              </div>
              {a.present ? <span className="text-meta text-muted">In your catalog</span> : <button type="button" onClick={() => onUse(a.id)} className={BUTTON}>Use</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
