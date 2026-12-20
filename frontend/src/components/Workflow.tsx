import { Check } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './ui/cn';

export function SectionTitle({ title, description, icon: Icon, action }: { title: string; description?: string; icon?: LucideIcon; action?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-xl leading-tight font-semibold sm:text-2xl">
          {Icon && <Icon className="size-5 shrink-0 text-primary" aria-hidden />}
          {t(title)}
        </h2>
        {description && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{t(description)}</p>}
      </div>
      {action}
    </header>
  );
}

export function Journey({ steps, current, variant = 'inline' }: {
  steps: readonly string[]; current: number; variant?: 'inline' | 'wizard';
}) {
  const { t } = useTranslation();
  const wizard = variant === 'wizard';
  return (
    <ol className={wizard ? 'grid auto-cols-fr grid-flow-col gap-1.5 border-b border-border bg-background/60 px-3 py-3 sm:gap-2 sm:px-6' : 'flex flex-wrap gap-x-4 gap-y-2 border-y border-border py-3'}>
      {steps.map((label, index) => (
        <li key={label} aria-current={index === current ? 'step' : undefined} className={cn(
          'flex min-w-0 items-center font-bold',
          wizard ? 'flex-col gap-1.5 rounded-xl px-1 py-2 text-center text-xs leading-tight sm:flex-row sm:gap-2 sm:px-2 sm:text-start sm:text-sm' : 'gap-2 text-sm',
          wizard && index === current && 'bg-mint text-primary',
          index > current && 'text-muted-foreground',
        )}>
          <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs', index < current && 'bg-mint', index === current && 'bg-primary text-primary-foreground')}>
            {wizard && index < current ? <Check className="size-4" /> : index + 1}
          </span>
          {t(label)}
        </li>
      ))}
    </ol>
  );
}

export function StatStrip({ values }: { values: Array<{ label: string; value: ReactNode; tone?: 'mint' | 'sky' | 'clay' | 'accent' }> }) {
  const { t } = useTranslation();
  const tones = { mint: 'bg-mint', sky: 'bg-sky', clay: 'bg-clay', accent: 'bg-accent' };
  return (
    <dl className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {values.map(({ label, value, tone = 'mint' }) => (
        <div key={label} className={cn('sticker-surface min-w-0 flex-1 px-3 py-2.5 sm:min-w-28', tones[tone])}>
          <dt className="text-sm leading-tight font-bold">{t(label)}</dt>
          <dd className="mt-1 font-display text-2xl leading-tight font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
