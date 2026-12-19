import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './ui/cn';

const shapes = {
  packing: 'rounded-[1.6rem_0.7rem_1.6rem_1.6rem] bg-accent before:absolute before:top-3 before:right-3 before:size-3 before:rounded-full before:border before:border-foreground/20 before:bg-background',
  inspection: 'rounded-[0.9rem_0.9rem_1.7rem_1.7rem] border-t-[7px] border-t-primary bg-mint',
  scan: 'rounded-2xl bg-card outline outline-dashed outline-offset-[-8px] outline-primary/45 p-5',
  stamp: 'rounded-[1.6rem] bg-clay outline outline-dashed outline-offset-[-8px] outline-destructive/55 p-5',
  ticket: 'rounded-[1.25rem] bg-sky before:absolute before:top-13 before:-left-2 before:size-4 before:rounded-full before:bg-background after:absolute after:top-13 after:-right-2 after:size-4 after:rounded-full after:bg-background',
  clipboard: 'mt-2 rounded-[1.2rem] bg-primary pt-5 text-primary-foreground before:absolute before:-top-2 before:left-1/2 before:h-3.5 before:w-16 before:-translate-x-1/2 before:rounded-lg before:border-2 before:border-card before:bg-accent',
  selection: 'rounded-[0.65rem_1.5rem_1.5rem_1.5rem] bg-mint/60',
} as const;

export function WorkflowSticker({ variant, title, icon: Icon, children }: {
  variant: keyof typeof shapes;
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section data-sticker={variant} className={cn('relative min-w-0 space-y-3 border-[3px] border-card p-4 shadow-[2px_4px_0_#24342d1a]', shapes[variant])}>
      <h2 className="flex min-w-0 items-center gap-2 font-display text-lg leading-tight font-semibold">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-card/85 text-foreground">
          <Icon className="size-4" aria-hidden />
        </span>
        {t(title)}
      </h2>
      {children}
    </section>
  );
}
