const SIZE = {
  24: 'size-3 rounded-[6px] text-[10px]',
  32: 'size-4 rounded-sm text-[11px]',
  40: 'size-5 rounded-sm text-[12px]',
} as const;

/** Two letters for an avatar: the first letters of two words, or the first two letters of one. */
export const initials = (name: string): string => {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
};

/**
 * A rounded square (8px) in Raised with a 1px Border and a two-letter monogram in mono: no illustration, no colour
 * per agent. The person at the keyboard is inverted (Light neutral with Primary letters).
 * `inset` is for an avatar that sits on a card. `live` outlines it in Signal: the agent is at work.
 */
export function Avatar({ text, size = 32, you = false, inset = false, live = false, title }: { text: string; size?: keyof typeof SIZE; you?: boolean; inset?: boolean; live?: boolean; title?: string }) {
  return (
    <span
      title={title}
      aria-hidden
      className={`inline-flex shrink-0 select-none items-center justify-center border font-mono font-medium ${SIZE[size]} ${live ? 'border-accent-ink' : 'border-border'} ${
        you ? 'border-border-strong bg-raised text-text-2' : `${inset ? 'bg-primary' : 'bg-raised'} text-secondary`
      }`}
    >
      {text}
    </span>
  );
}
import { useEffect, useState } from 'react';
import type { AgentDef } from '@shared/agent-file';
import type { ImageInput } from '@shared/attachments';
import { faceImage } from './faces';
import { SlimeImage } from './SlimeImage';


const images = new Map<string, Promise<ImageInput | null>>();

export function forgetImage(id: string): void {
  images.delete(id);
}

export function AgentAvatar({ agent, name, size = 32, inset = false, live = false, title }: { agent?: Pick<AgentDef, 'id' | 'avatar'>; name: string; size?: 24 | 32 | 40; inset?: boolean; live?: boolean; title?: string }) {
  const [loaded, setLoaded] = useState<{ id: string; image: ImageInput | null }>();
  const id = agent?.id;
  const avatar = agent?.avatar;
  useEffect(() => {
    if (!id || avatar !== 'custom') return;
    let active = true;
    let image = images.get(id);
    if (!image) {
      image = window.ark.catalog.image(id).catch(() => null);
      images.set(id, image);
    }
    void image.then((value) => { if (active) setLoaded({ id, image: value }); });
    return () => { active = false; };
  }, [id, avatar]);
  const picture = avatar === 'custom' && loaded && loaded.id === id ? loaded.image : null;
  if (picture) return <span title={title} aria-hidden className={`inline-flex shrink-0 overflow-hidden rounded-full border ${live ? 'border-accent-ink' : 'border-transparent'} ${SIZE[size]}`}><img className="h-full w-full object-cover" src={`data:${picture.mime};base64,${picture.data}`} alt="" /></span>;
  const face = avatar && faceImage(avatar);
  if (face) return <span title={title} aria-hidden className={`inline-flex shrink-0 overflow-hidden rounded-full border ${live ? 'border-accent-ink' : 'border-transparent'} ${SIZE[size]} ${inset ? 'bg-primary' : 'bg-raised'}`}><SlimeImage src={face} phase={id || avatar || name} /></span>;
  return <Avatar text={initials(name)} size={size} inset={inset} live={live} title={title} />;
}
