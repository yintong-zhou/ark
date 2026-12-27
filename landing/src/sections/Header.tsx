import { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { REPO } from '../content';

const LINKS = [
  { href: '#how', label: 'How it works' },
  { href: '#agents', label: 'Agents' },
  { href: '#teams', label: 'Teams' },
  { href: '#control', label: 'Control' },
  { href: '#usage', label: 'Usage' },
  { href: '#tools', label: 'Tools' },
];

export function Header() {
  const [open, setOpen] = useState(false);
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    const closeOutside = (event: PointerEvent) => {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
    };
    const desktop = window.matchMedia('(min-width: 48rem)');
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeOutside);
    desktop.addEventListener('change', closeOnDesktop);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOutside);
      desktop.removeEventListener('change', closeOnDesktop);
    };
  }, [open]);

  return (
    <header ref={header} className="sticky top-0 z-20 border-b border-line bg-rail/90 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between px-4 md:px-6">
        <a href="#top" aria-label="Ark, home page" className="flex items-center gap-3 font-heading text-lg font-semibold text-ink">
          <img src="/ark-icona-piccola-scura.svg" alt="" width="28" height="28" className="size-7" />
          Ark
        </a>
        <nav aria-label="Sections" className="hidden items-center gap-5 md:flex lg:gap-8">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="text-sm text-body transition-colors hover:text-ink lg:text-[15px]">
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-1">
          <a href={REPO} target="_blank" rel="noreferrer" aria-label="View on GitHub" title="View on GitHub" className="inline-flex size-10 items-center justify-center rounded-control text-body transition-colors hover:bg-raised hover:text-ink">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" /></svg>
          </a>
          <button ref={toggle} type="button" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="mobile-sections" title={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((current) => !current)} className="inline-flex size-10 items-center justify-center rounded-control text-body transition-colors hover:bg-raised hover:text-ink md:hidden">
            {open ? <X size={20} strokeWidth={1.8} aria-hidden="true" /> : <Menu size={20} strokeWidth={1.8} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <nav id="mobile-sections" aria-label="Sections" hidden={!open} className="absolute inset-x-0 top-full border-b border-line bg-sidebar px-4 py-2 shadow-lg md:hidden">
        {LINKS.map((link) => (
          <a key={link.href} href={link.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-control px-3 text-body hover:bg-raised hover:text-ink">
            {link.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
