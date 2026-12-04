import { ArrowDown, ArrowUp, Icon } from './Icons';

/** Commits ahead of and behind the upstream branch. */
export function GitDivergence({ ahead, behind }: { ahead: number; behind: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-[6px] text-meta text-muted" title={`${ahead} commits ahead, ${behind} behind`} aria-label={`${ahead} commits ahead, ${behind} behind`}>
      {([['up', ahead], ['down', behind]] as const).map(([direction, count]) => (
        <span key={direction} className="inline-flex items-center gap-[2px]">
          <Icon icon={direction === 'up' ? ArrowUp : ArrowDown} size={12} />
          <span aria-hidden="true">{count}</span>
        </span>
      ))}
    </span>
  );
}
