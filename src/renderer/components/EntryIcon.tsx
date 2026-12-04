import { File, Folder, FolderOpen } from 'lucide-react';
import { Icon } from './Icons';

/** VS Code-inspired file markers, shared by the explorer, Git and editor tabs. */
export function EntryIcon({ name, folder = false, open = false }: { name: string; folder?: boolean; open?: boolean }) {
  const lower = name.toLowerCase();
  const ext = lower.split('.').pop() ?? '';
  let symbol = '';
  let color = '#c5c5c5';
  if (lower.startsWith('.git')) [symbol, color] = ['◆', '#f07755'];
  else if (lower === 'package.json' || lower === 'package-lock.json') [symbol, color] = ['⬡', '#e87979'];
  else if (lower === 'dockerfile') [symbol, color] = ['▰', '#58a6d7'];
  else if (['ts', 'js'].includes(ext)) [symbol, color] = [ext.toUpperCase(), ext === 'ts' ? '#519aba' : '#e5c07b'];
  else if (['tsx', 'jsx'].includes(ext)) [symbol, color] = ['⚛', '#61dafb'];
  else if (['json', 'jsonc'].includes(ext)) [symbol, color] = ['{}', '#e5c07b'];
  else if (ext === 'md' || ext === 'mdx') [symbol, color] = ['M↓', '#75b7d7'];
  else if (ext === 'html') [symbol, color] = ['5', '#e37933'];
  else if (['css', 'scss', 'less'].includes(ext)) [symbol, color] = ['#', ext === 'scss' ? '#ce80a6' : '#519aba'];
  else if (['yml', 'yaml', 'toml', 'ini'].includes(ext)) [symbol, color] = ['⚙', '#b7b7b7'];
  else if (ext === 'py') [symbol, color] = ['Py', '#e5c07b'];
  else if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'].includes(ext)) [symbol, color] = ['▧', '#b48ead'];
  else if (ext === 'lock') [symbol, color] = ['⌑', '#a3a3a3'];
  return (
    <span aria-hidden className="flex size-[16px] shrink-0 items-center justify-center" style={{ color }}>
      {folder ? (
        <Icon icon={open ? FolderOpen : Folder} size={16} className="text-[#dcb67a]" />
      ) : symbol ? <span className="text-[10px] font-bold leading-none">{symbol}</span> : (
        <Icon icon={File} size={16} />
      )}
    </span>
  );
}
