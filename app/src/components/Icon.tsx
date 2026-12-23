import type { LucideIcon, LucideProps } from 'lucide-react';

/** The icons the app uses, re-exported so the bundle only contains these glyphs. */
export {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Check,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleAlert,
  ClipboardCopy,
  Clock,
  Copy,
  Cpu,
  Database,
  Disc,
  Download,
  Ellipsis,
  ExternalLink,
  File,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  History,
  House,
  Keyboard,
  Layers,
  LayoutGrid,
  ListMinus,
  ListPlus,
  LogOut,
  Maximize2,
  MemoryStick,
  Minimize2,
  Minus,
  Monitor,
  Package,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
export type { LucideIcon };

interface IconProps extends Omit<LucideProps, 'ref' | 'aria-label' | 'size' | 'strokeWidth'> {
  icon: LucideIcon;
  /** Accessible name; icons without one are hidden from assistive technology. */
  label?: string;
}

/**
 * One icon style for the whole app: 16 px, a 1.5 px stroke whatever the size, decorative
 * unless `label` is given.
 */
export function Icon({ icon: Glyph, label, ...rest }: IconProps) {
  return (
    <Glyph
      size={16}
      strokeWidth={1.5}
      absoluteStrokeWidth
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
      focusable="false"
      {...rest}
    />
  );
}
