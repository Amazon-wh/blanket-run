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

export function StatusBadge({ value }: StatusBadgeProps) {
  const classes =
    BADGE_CLASSES[value] || 'bg-slate-100 text-slate-800 border-slate-200';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${classes}`}
    >
      {value.replaceAll('_', ' ')}
    </span>
  );
}
