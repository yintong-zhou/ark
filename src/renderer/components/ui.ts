// Compact 32px controls share an 8px radius and 12px horizontal inset.
const CONTROL = 'control-key inline-flex h-4 shrink-0 items-center justify-center gap-1 rounded-sm px-1.5 text-body disabled:opacity-60';

/** The call to action of a screen or card: a Signal fill. */
export const CTA = `${CONTROL} !border-transparent bg-accent font-medium text-on-accent enabled:hover:brightness-95`;
/** Any other action, on a Content or Sidebar surface: Surface, outlined, Raised on hover. */
export const BUTTON = `${CONTROL} bg-surface text-secondary enabled:hover:bg-raised`;
/** Any other action, inside a card (a Surface button would vanish there). */
export const BUTTON_INSET = `${CONTROL} bg-primary text-secondary enabled:hover:bg-raised`;
/** A quiet text action. */
export const LINK = 'rounded-xs text-muted hover:text-secondary';

/** A text field on a Content surface: FIELD for several lines, INPUT for one line or a select. */
const FIELD_LOOK = 'control-inset min-w-0 rounded-sm bg-surface px-1.5 text-body text-neutral-light placeholder:text-muted focus-visible:border-border-strong';
export const FIELD = `${FIELD_LOOK} py-1`;
export const INPUT = `${FIELD_LOOK} h-4`;
/** A field inside a card. */
export const FIELD_INSET = 'control-inset h-4 min-w-0 rounded-sm bg-primary px-1.5 text-body text-neutral-light focus-visible:border-border-strong';

export const MUTED = 'text-muted';

/** A 32px square action with only an icon: muted until pointed at. */
export const ICON_BUTTON = 'flex size-4 shrink-0 items-center justify-center rounded-sm text-muted enabled:hover:bg-raised enabled:hover:text-secondary disabled:opacity-40';
/** The call to action as an icon alone (Send): the one filled Signal button of a screen. */
export const CTA_ICON = 'flex size-4 shrink-0 items-center justify-center rounded-sm bg-accent text-on-accent enabled:hover:brightness-95 disabled:opacity-60';
