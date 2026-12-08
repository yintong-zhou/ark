import { ArrowLeft, ArrowRight, ArrowUp, ArrowDown, ArrowDownToLine, ArrowUpFromLine, ArrowDownUp, ChartBar, Clock, History, User, LayoutGrid, SquareTerminal, Globe, MessageSquareText, Files, GitBranch, Network, PanelRightOpen, PanelRightClose, SlidersHorizontal, Plus, FilePlus, FolderPlus, Minus, Undo2, File, Paperclip, Smile, Pause, X, ListChecks, Pencil, Trash2, RefreshCw, CircleArrowDown, Download, Upload, Database, ShieldAlert, ShieldCheck, ShieldOff, ChevronDown, Plug, Cpu, Bot, type LucideIcon } from 'lucide-react';

export function Icon({ icon: Glyph, size = 20, className }: { icon: LucideIcon; size?: number; className?: string }) {
  return <Glyph size={size} strokeWidth={1.8} aria-hidden="true" className={className} />;
}

export const ClockIcon = () => <Icon icon={Clock} size={16} />;
export const ArrowIcon = ({ dir }: { dir: 'back' | 'forward' }) => <Icon icon={dir === 'back' ? ArrowLeft : ArrowRight} />;
export const UsageIcon = () => <Icon icon={ChartBar} />;
const NAV = { history: History, accounts: User, status: SquareTerminal, catalog: LayoutGrid, general: SlidersHorizontal, integrations: Plug, engines: Cpu };
export const NavIcon = ({ kind }: { kind: keyof typeof NAV }) => <Icon icon={NAV[kind]} />;
export const TerminalIcon = () => <Icon icon={SquareTerminal} />;
export const GlobeIcon = () => <Icon icon={Globe} />;
export const ThreadIcon = () => <Icon icon={MessageSquareText} />;
export const ExplorerIcon = () => <Icon icon={Files} />;
export const GitBranchIcon = () => <Icon icon={GitBranch} />;
export const BackIcon = () => <ArrowIcon dir="back" />;
export const ForwardIcon = () => <ArrowIcon dir="forward" />;
export const AgentsIcon = () => <Icon icon={Network} />;
export const ChatIcon = () => <Icon icon={Bot} />;
export const PanelRightIcon = ({ open }: { open: boolean }) => <Icon icon={open ? PanelRightClose : PanelRightOpen} />;
export const SettingsIcon = () => <Icon icon={SlidersHorizontal} />;
export const PlusIcon = () => <Icon icon={Plus} />;
export const NewFileIcon = () => <Icon icon={FilePlus} />;
export const NewFolderIcon = () => <Icon icon={FolderPlus} />;
export const MinusIcon = () => <Icon icon={Minus} />;
export const DiscardIcon = () => <Icon icon={Undo2} />;
export const FileIcon = () => <Icon icon={File} />;
export const PaperclipIcon = () => <Icon icon={Paperclip} />;
export const SmileIcon = () => <Icon icon={Smile} />;
export const SendIcon = () => <Icon icon={ArrowUp} />;
export const PauseIcon = () => <Icon icon={Pause} />;
export const CloseIcon = () => <Icon icon={X} />;
export const TasksIcon = () => <Icon icon={ListChecks} />;
export const EditIcon = () => <Icon icon={Pencil} />;
export const TrashIcon = () => <Icon icon={Trash2} />;
export const RefreshIcon = () => <Icon icon={RefreshCw} />;
export const FetchIcon = () => <Icon icon={CircleArrowDown} />;
export const PullIcon = () => <Icon icon={ArrowDownToLine} />;
export const PushIcon = () => <Icon icon={ArrowUpFromLine} />;
const TOKEN = { input: Download, cached: Database, output: Upload };
export const TokenIcon = ({ kind }: { kind: keyof typeof TOKEN }) => <Icon icon={TOKEN[kind]} size={12} />;
const ACCESS = { ask: ShieldAlert, auto: ShieldCheck, full: ShieldOff };
export const AccessIcon = ({ mode }: { mode: keyof typeof ACCESS }) => <Icon icon={ACCESS[mode]} />;
export const ChevronIcon = () => <Icon icon={ChevronDown} size={12} />;
export const SortIcon = () => <Icon icon={ArrowDownUp} size={12} />;
export { ArrowUp, ArrowDown };

import { CircleQuestionMark, Users, Ban, Check, ClipboardList, Play, Layers, Lock, Bell, TriangleAlert, Info, Tag, Folder, Lightbulb, ThumbsUp, ThumbsDown, AtSign } from 'lucide-react';
import type { Phase } from '@shared/thread';

const ICONS = { question: CircleQuestionMark, team: Users, blocked: Ban, check: Check, plan: ClipboardList, start: Play, phase: Layers, lock: Lock, working: Clock, waiting: Bell, warning: TriangleAlert, info: Info, tag: Tag, folder: Folder, idea: Lightbulb, doc: File, good: ThumbsUp, bad: ThumbsDown, mention: AtSign };
export type StateKind = keyof typeof ICONS;
export const StateIcon = ({ kind, className = 'size-2' }: { kind: StateKind; className?: string }) => <Icon icon={ICONS[kind]} className={`shrink-0 ${className}`} />;
export const PHASE_ICON: Record<Phase, StateKind> = { team: 'team', planning: 'plan', build: 'phase', done: 'check' };
export const Disclosure = ({ open = true, className = 'size-[14px]' }: { open?: boolean; className?: string }) => <Icon icon={ChevronDown} className={`shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? '' : '-rotate-90'} ${className}`} />;
