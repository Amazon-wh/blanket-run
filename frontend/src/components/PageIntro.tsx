import { Localized } from '../locales/i18n';
import { m, useReducedMotion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function PageIntro({ title, description, icon: Icon, action }: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <m.header
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-primary/10 bg-linear-to-br from-primary/10 via-primary/5 to-card p-5 sm:p-7"
    >
      <div className="flex min-w-0 items-start gap-3 sm:gap-4">
        {Icon && <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary text-white sm:size-13"><Icon className="size-5" aria-hidden /></span>}
        <div>
          <h1 className="text-2xl leading-tight font-extrabold tracking-tight sm:text-3xl"><Localized text={title} /></h1>
          {description && <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base"><Localized text={description} /></p>}
        </div>
      </div>
      {action}
    </m.header>
  );
}
