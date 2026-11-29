import { useId } from 'react';
import { Highlight, LayoutGroup } from '../motion';

/** A segmented control: one button per option, a sliding highlight under the chosen one. */
export function Choice<T extends string>({ label, value, options, onPick, fill = false }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void; fill?: boolean }) {
  const group = useId();
  return (
    <LayoutGroup id={group}>
      <div role="group" aria-label={label} className={`control-inset flex h-5 items-center rounded-sm bg-primary p-0.5 ${fill ? 'w-full' : 'w-fit'}`}>
        {options.map(([v, text]) => (
          <button
            key={v}
            onClick={() => onPick(v)}
            aria-pressed={value === v}
            className={`relative isolate h-full rounded-xs px-1.5 text-body ${fill ? 'flex-1' : ''} ${value === v ? 'text-secondary' : 'text-muted hover:text-secondary'}`}
          >
            {value === v && <Highlight group={group} className="control-raised absolute inset-0 -z-10 rounded-xs bg-raised" />}
            <span>{text}</span>
          </button>
        ))}
      </div>
    </LayoutGroup>
  );
}
