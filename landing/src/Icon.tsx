import { User, GitBranch, Check, Folder, SquareTerminal, Globe, Lock, Eye, Copy, Plus, type LucideIcon } from 'lucide-react';

const ICONS = { user: User, branch: GitBranch, check: Check, files: Folder, terminal: SquareTerminal, globe: Globe, lock: Lock, eye: Eye, copy: Copy, plus: Plus } satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;
export function Icon({ name, className = 'text-muted' }: { name: IconName; className?: string }) {
  const Glyph = ICONS[name];
  return <Glyph size={20} strokeWidth={1.8} aria-hidden="true" className={className} />;
}
