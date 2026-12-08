import { motion, useReducedMotion } from 'motion/react';
import { SLOW } from '../motion';

/** Usage bar: a Border track and a Signal fill (Signal ink in the light theme). */
export function Bar({ pct, wide = false, full = false, label }: { pct?: number; wide?: boolean; full?: boolean; label: string }) {
  const reduced = useReducedMotion(); // clip-path is not covered by MotionConfig's reduced-motion policy
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={`relative h-1 shrink-0 rounded-xs bg-border ${full ? 'w-full' : wide ? 'w-13' : 'w-8'}`}
    >
      {pct !== undefined && (
        // a full-width fill, uncovered from the left: animates a clip, not the width
        <motion.div
          className="h-full rounded-xs bg-accent-ink"
          initial={reduced ? false : { clipPath: 'inset(0 100% 0 0 round 4px)' }}
          animate={{ clipPath: `inset(0 ${100 - Math.min(100, Math.max(0, pct))}% 0 0 round 4px)` }}
          transition={reduced ? { duration: 0 } : SLOW}
        />
      )}
    </div>
  );
}

/**
 * Progress by phase: one 3px segment per unit, 4px apart, filled in Signal; the one in progress is part filled.
 * Past 16 units the segments would be slivers, so it falls back to the plain bar.
 */
export function Segments({ total, pct, label }: { total: number; pct: number; label: string }) {
  if (total > 16) return <Bar full pct={pct} label={label} />;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="flex w-full gap-[4px]">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="h-[3px] min-w-0 flex-1 overflow-hidden rounded-full bg-border">
          <span className="block h-full rounded-full bg-accent-ink" style={{ width: `${Math.max(0, Math.min(1, (pct / 100) * total - i)) * 100}%` }} />
        </span>
      ))}
    </div>
  );
}
