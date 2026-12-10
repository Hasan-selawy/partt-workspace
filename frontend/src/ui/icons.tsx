import {
  Archive, ArchiveRestore, ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, Briefcase, Calendar, CalendarOff, Check, ChevronDown,
  ChevronLeft, ChevronRight, Circle, CircleAlert, CircleCheck, CircleCheckBig, CircleDotDashed, Clock, CloudUpload, Copy, Download,
  Ellipsis, ExternalLink, Eye, EyeOff, FileArchive, FileImage, FileText, FileVideo, Folder, FolderPlus, Globe, HardDrive, Image, Import, Info, KeyRound,
  LayoutDashboard, LayoutGrid, Link, List, ListChecks, Lock, LogOut, MapPin, Menu, Minus, Monitor, Moon, PanelLeft, Paperclip, Pencil, PenTool,
  Plus, Power, RefreshCw, RotateCcw, Search, Settings, Snowflake, SquareCheck, SquareKanban, Sun, Table, Trash2, TriangleAlert, Upload, User,
  UserPlus, Users, X, type LucideIcon,
} from 'lucide-react'
import { cx } from '../lib/model'

const ICONS: Record<string, LucideIcon> = {
  'archive': Archive, 'archive-restore': ArchiveRestore, 'arrow-down': ArrowDown, 'arrow-right': ArrowRight, 'arrow-up': ArrowUp,
  'arrow-up-down': ArrowUpDown, 'briefcase': Briefcase, 'calendar': Calendar, 'calendar-off': CalendarOff, 'check': Check,
  'chevron-down': ChevronDown, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, 'circle': Circle, 'circle-alert': CircleAlert,
  'circle-check': CircleCheck, 'circle-check-big': CircleCheckBig, 'circle-dot-dashed': CircleDotDashed, 'clock': Clock,
  'cloud-upload': CloudUpload, 'copy': Copy, 'download': Download, 'ellipsis': Ellipsis, 'external-link': ExternalLink, 'eye': Eye, 'eye-off': EyeOff,
  'file-archive': FileArchive, 'file-image': FileImage, 'file-text': FileText, 'file-video': FileVideo, 'folder': Folder, 'folder-plus': FolderPlus, 'globe': Globe,
  'hard-drive': HardDrive, 'image': Image, 'import': Import, 'info': Info, 'key-round': KeyRound, 'layout-dashboard': LayoutDashboard,
  'layout-grid': LayoutGrid, 'link': Link, 'list': List, 'list-checks': ListChecks, 'lock': Lock, 'log-out': LogOut, 'map-pin': MapPin,
  'menu': Menu, 'minus': Minus, 'monitor': Monitor, 'moon': Moon, 'panel-left': PanelLeft, 'paperclip': Paperclip, 'pencil': Pencil, 'pen-tool': PenTool,
  'plus': Plus, 'power': Power, 'refresh-cw': RefreshCw, 'rotate-ccw': RotateCcw, 'search': Search, 'settings': Settings, 'snowflake': Snowflake,
  'square-check': SquareCheck, 'square-kanban': SquareKanban, 'sun': Sun, 'table': Table, 'trash-2': Trash2,
  'triangle-alert': TriangleAlert, 'upload': Upload, 'user': User, 'user-plus': UserPlus, 'users': Users, 'x': X,
}
export type IconName = keyof typeof ICONS

export function I({ n, s = 18, c }: { n: IconName; s?: number; c?: string }) {
  const Icon = ICONS[n]
  return <Icon className={cx('i', c)} width={s} height={s} strokeWidth={1.9} aria-hidden="true" />
}
