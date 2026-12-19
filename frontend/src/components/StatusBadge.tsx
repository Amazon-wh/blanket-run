import { Localized } from '../locales/i18n';
import { Badge } from './ui/surfaces';

interface StatusBadgeProps {
  value: string;
}

const BADGE_CLASSES: Record<string, string> = {
  CREATED: 'bg-slate-100 text-slate-800 border-slate-200',
  PICKUP_SCHEDULED: 'bg-sky-100 text-sky-800 border-sky-200',
  COLLECTED: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  DROPPED_OFF: 'bg-amber-100 text-amber-900 border-amber-200',
  VERIFIED: 'bg-teal-100 text-teal-800 border-teal-200',
  ADDED_TO_INVENTORY: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',

  AVAILABLE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  RESERVED: 'bg-amber-100 text-amber-900 border-amber-200',
  PICKED_UP: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  DELIVERED: 'bg-sky-100 text-sky-800 border-sky-200',
  CANCELLED: 'bg-slate-200 text-slate-700 border-slate-300',

  OPEN: 'bg-amber-100 text-amber-900 border-amber-200',
  PARTIALLY_ALLOCATED: 'bg-sky-100 text-sky-800 border-sky-200',
  FULLY_ALLOCATED: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  IN_PROGRESS: 'bg-purple-100 text-purple-800 border-purple-200',
  FULFILLED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  ON_HOLD: 'bg-orange-100 text-orange-800 border-orange-200',

  CRITICAL: 'bg-rose-100 text-rose-800 border-rose-300',
  HIGH: 'bg-orange-100 text-orange-800 border-orange-200',
  MEDIUM: 'bg-amber-100 text-amber-900 border-amber-200',
  LOW: 'bg-slate-100 text-slate-700 border-slate-200',
};

const LABELS: Record<string, string> = {
  ADDED_TO_INVENTORY: 'Added to stock',
  VERIFIED: 'Checked by centre',
  PARTIALLY_ALLOCATED: 'Some supplies set aside',
  FULLY_ALLOCATED: 'Supplies set aside',
  FULFILLED: 'Received in full',
  PICKUP_PENDING: 'Ready for pickup',
  REALLOCATION_REQUIRED: 'Needs a new destination',
  DATA_UNAVAILABLE: 'Data unavailable',
};

export function statusLabel(value: string) {
  const sentence = value.toLowerCase().replaceAll('_', ' ');
  return LABELS[value] ?? (sentence.charAt(0).toUpperCase() + sentence.slice(1));
}

export function StatusBadge({ value }: StatusBadgeProps) {
  return <Badge className={BADGE_CLASSES[value] ?? 'border-border bg-muted text-foreground'}><Localized text={statusLabel(value)} /></Badge>;
}
