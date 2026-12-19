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
      initial={reduced ? false : { opacity: 0.78, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="flex flex-wrap items-end justify-between gap-x-5 gap-y-3 border-b border-border pb-5 sm:pb-6"
    >
      <div className="min-w-0">
        <h1 className="flex items-center gap-3 text-[clamp(2rem,4vw,3.15rem)] leading-none font-semibold tracking-[-0.035em]">
          {Icon && <Icon className="size-7 shrink-0 text-primary sm:size-9" strokeWidth={1.7} aria-hidden />}
          <Localized text={title} />
        </h1>
        {description && <p className="mt-2 max-w-xl leading-relaxed text-muted-foreground"><Localized text={description} /></p>}
      </div>
      {action}
    </m.header>
  );
}
