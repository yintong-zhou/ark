import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useOverlay } from '../browser/overlay';
import { StateIcon } from './Icons';

const WIDTH = 280;

/**
 * An explanatory note behind a small info button, so it takes no room until asked for. Warnings, errors, status and
 * empty states stay inline: only notes that explain go here (brand-guidelines.md).
 */
export function InfoTip({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  const [anchor, setAnchor] = useState<DOMRect>();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`About ${label}`}
        title={`About ${label}`}
        aria-haspopup="dialog"
        aria-expanded={anchor !== undefined}
        onClick={() => setAnchor(anchor ? undefined : button.current!.getBoundingClientRect())}
        className={`inline-flex size-[20px] shrink-0 items-center justify-center rounded-xs align-middle text-muted hover:text-secondary ${anchor ? 'text-secondary' : ''} ${className}`}
      >
        <StateIcon kind="info" className="size-[14px]" />
      </button>
      {anchor && <Note label={label} anchor={anchor} trigger={button} onClose={() => setAnchor(undefined)}>{children}</Note>}
    </>
  );
}

/**
 * A labelled form field with an optional hint behind the info button. The button comes after the control in the DOM,
 * so the label still names and focuses the control (a label targets its first labelable descendant); the grid draws
 * the button next to the label text.
 */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="grid grid-cols-[auto_1fr] items-center gap-x-[4px] gap-y-0.5">
      <span className="text-meta text-muted">{label}</span>
      <span className="col-span-2 row-start-2 flex flex-col">{children}</span>
      {hint && <span className="col-start-2 row-start-1 flex"><InfoTip label={label}>{hint}</InfoTip></span>}
    </label>
  );
}

function Note({ label, anchor, trigger: triggerRef, onClose, children }: { label: string; anchor: DOMRect; trigger: RefObject<HTMLButtonElement | null>; onClose: () => void; children: ReactNode }) {
  useOverlay();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const trigger = triggerRef.current;
    // a press on the trigger is its own toggle, not an outside click
    const outside = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && !trigger?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
      trigger?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true); // before a dialog or menu underneath closes on the same Escape
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose, triggerRef]);

  // below the button, or above it when the lower half has less room
  const below = anchor.bottom < window.innerHeight / 2 || window.innerHeight - anchor.bottom > 200;
  const left = Math.max(8, Math.min(anchor.left - 8, window.innerWidth - WIDTH - 8));
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      style={{ left, width: WIDTH, ...(below ? { top: anchor.bottom + 6, maxHeight: window.innerHeight - anchor.bottom - 14 } : { bottom: window.innerHeight - anchor.top + 6, maxHeight: anchor.top - 14 }) }}
      className="surface-floating arrive no-drag fixed z-50 max-w-[calc(100vw-16px)] overflow-y-auto rounded-md bg-sidebar px-2 py-1.5 text-meta text-secondary [&_p+p]:mt-1"
    >
      {children}
    </div>,
    document.body,
  );
}
