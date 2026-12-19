import { Localized } from '../locales/i18n';
import { Badge } from './ui/surfaces';

interface StatusBadgeProps {
  value: string;
}

const BADGE_CLASSES: Record<string, string> = {
  CREATED: 'bg-slate-100 text-slate-800 border-slate-200',
  PICKUP_SCHEDULED: 'bg-sky-100 text-sky-800 border-sky-200',
  COLLECTED: 'bg-sky text-foreground border-transparent',
  DROPPED_OFF: 'bg-accent/75 text-foreground border-transparent',
  VERIFIED: 'bg-mint text-foreground border-transparent',
  ADDED_TO_INVENTORY: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',

  AVAILABLE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  RESERVED: 'bg-accent/75 text-foreground border-transparent',
  PICKED_UP: 'bg-sky text-foreground border-transparent',
  DELIVERED: 'bg-sky-100 text-sky-800 border-sky-200',
  CANCELLED: 'bg-slate-200 text-slate-700 border-slate-300',

  OPEN: 'bg-accent/75 text-foreground border-transparent',
  PARTIALLY_ALLOCATED: 'bg-sky-100 text-sky-800 border-sky-200',
  FULLY_ALLOCATED: 'bg-sky text-foreground border-transparent',
  IN_PROGRESS: 'bg-sky text-foreground border-transparent',
  FULFILLED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  ON_HOLD: 'bg-orange-100 text-orange-800 border-orange-200',

  CRITICAL: 'bg-clay text-foreground border-transparent',
  HIGH: 'bg-orange-100 text-orange-800 border-orange-200',
  MEDIUM: 'bg-accent/75 text-foreground border-transparent',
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
  AWAITING_SHELTER_CONFIRMATION: 'Awaiting shelter confirmation',
  DATA_UNAVAILABLE: 'Data unavailable',
};

export function statusLabel(value: string) {
  const sentence = value.toLowerCase().replaceAll('_', ' ');
  return LABELS[value] ?? (sentence.charAt(0).toUpperCase() + sentence.slice(1));
}

export function StatusBadge({ value }: StatusBadgeProps) {
  return <Badge className={BADGE_CLASSES[value] ?? 'border-border bg-muted text-foreground'}><Localized text={statusLabel(value)} /></Badge>;
}
