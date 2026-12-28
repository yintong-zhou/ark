import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';
import { isOpenRouterChatModel, type OpenRouterModelInfo } from '@shared/openrouter';
import { useOverlay } from '../browser/overlay';
import { Icon } from './Icons';
import { BUTTON, ICON_BUTTON, INPUT } from './ui';

type Props = {
  value: string;
  onChange: (id: string) => void;
  models: OpenRouterModelInfo[];
  loading: boolean;
  error?: string;
  onRetry?: () => void;
  label: string;
};

/** The parent validates the typed ID independently of catalog availability. */
export function OpenRouterModel({ value, onChange, models, loading, error, onRetry, label }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<string>();
  const query = models.some((m) => m.id === value) ? '' : value.trim().toLowerCase();
  const matches = models.filter(m => m.id.toLowerCase().includes(query) || m.name.toLowerCase().includes(query));
  const active = matches.findIndex(m => m.id === highlight);
  const expanded = open && models.length > 0;
  const close = () => { setOpen(false); setHighlight(undefined); };
  const edit = (text: string) => { setOpen(true); setHighlight(undefined); onChange(text.trimStart()); };
  const choose = (id: string) => { close(); onChange(id); };
  const navigate = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (open && (event.key === 'Escape' || event.key === 'Enter')) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter' && active >= 0) choose(matches[active].id);
      else close();
    } else if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setOpen(true);
      const last = matches.length - 1;
      const next = event.key === 'ArrowDown' ? (active + 1) % matches.length : active <= 0 ? last : active - 1;
      setHighlight(matches[next].id);
    }
  };
  return <div className="min-w-0 [anchor-scope:--model-field]">
    <div className="relative flex items-center [anchor-name:--model-field]">
      <Icon icon={Search} size={16} className="pointer-events-none absolute left-1 text-muted" />
      <input ref={input} role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined} aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        placeholder="Search or enter a model ID" autoComplete="off" spellCheck={false} value={value} title={value}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => { close(); if (value !== value.trim()) onChange(value.trim()); }} onKeyDown={navigate}
        onChange={event => edit(event.target.value)} className={`${INPUT} w-full px-4! font-mono text-meta!`} />
      {value && <button type="button" className={`${ICON_BUTTON} absolute right-0`} aria-label="Clear model" title="Clear model"
        onMouseDown={event => event.preventDefault()} onClick={() => { input.current?.focus(); edit(''); }}>
        <Icon icon={X} size={16} />
      </button>}
    </div>
    {expanded && <Suggestions id={listId} label={label} matches={matches} active={active} choose={choose} />}
    {!open && value && !isOpenRouterChatModel(value) && <p className="mt-0.5 text-meta text-warning-text">Enter a chat model ID in provider/model format. Realtime transcription, batch and online variants are unavailable.</p>}
    {loading ? <p role="status" className="mt-0.5 text-meta text-muted">Loading models...</p> :
      error && <div role="status" className="mt-0.5 flex items-center gap-1 text-meta text-warning-text">
        <span className="min-w-0 wrap-anywhere">{error} You can still enter a model ID.</span>
        {onRetry && <button type="button" className={BUTTON} onClick={onRetry}>Retry</button>}
      </div>}
  </div>;
}

function Suggestions({ id, label, matches, active, choose }: {
  id: string; label: string; matches: OpenRouterModelInfo[]; active: number; choose: (id: string) => void;
}) {
  useOverlay();
  const list = useRef<HTMLUListElement>(null);
  // Keep the popup inside its dialog in the DOM, but above clipping and transformed ancestors.
  useLayoutEffect(() => { list.current?.showPopover(); }, []);
  useLayoutEffect(() => {
    if (active < 0) list.current?.scrollTo(0, 0);
    else list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, matches.length]);
  return <ul ref={list} id={id} role="listbox" aria-label={label} popover="manual"
    onMouseDown={event => event.preventDefault()} onClick={event => event.preventDefault()}
    className="surface-floating no-drag fixed inset-auto mx-0 my-0.5 w-[anchor-size(width)] max-h-[min(256px,100%-12px)] overflow-y-auto overscroll-contain rounded-md bg-sidebar p-0.5 text-meta text-neutral-light [position-anchor:--model-field] [position-area:bottom_span-right] [position-try-fallbacks:flip-block] [position-try-order:most-height]">
    {matches.map((model, index) => <li key={model.id} id={`${id}-${index}`} role="option" aria-selected={active === index}
      onClick={() => choose(model.id)} className="flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 wrap-anywhere hover:bg-raised aria-selected:bg-selected aria-selected:text-secondary">
      <span className="min-w-0 flex-1">
        {model.name !== model.id && <span className="block">{model.name}</span>}
        <span className="mono block text-text-2">{model.id}</span>
      </span>
      <span className="shrink-0 text-muted">{model.supportsTools === true ? 'Tool calling' : model.supportsTools === false ? 'Chat only' : 'Tools unknown'}</span>
    </li>)}
    {!matches.length && <li role="presentation" className="p-1 text-muted">No matches. You can enter a model ID directly.</li>}
  </ul>;
}
