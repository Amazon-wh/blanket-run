import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';
import { Button } from './button';

export function Dialog({ open, onClose, title, description, busy, initialFocusSelector, placement = 'center', children }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  busy?: boolean;
  initialFocusSelector?: string;
  placement?: 'center' | 'bottom';
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const content = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  return (
    <RadixDialog.Root open={open} onOpenChange={(value) => { if (!value && !busy) onClose(); }}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-foreground/45 backdrop-blur-[2px] motion-safe:data-[state=open]:animate-[fade-in_150ms_ease-out] motion-safe:data-[state=closed]:animate-[fade-out_140ms_ease-in_both]" />
        <RadixDialog.Content
          ref={content}
          onOpenAutoFocus={(event) => {
            returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const initial = initialFocusSelector && content.current?.querySelector<HTMLElement>(initialFocusSelector);
            if (initial) {
              event.preventDefault();
              initial.focus();
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = returnFocus.current;
            (trigger?.isConnected && !trigger.matches(':disabled') ? trigger : document.getElementById('workspace-main'))?.focus({ preventScroll: true });
          }}
          className={cn('workspace-controls wrap-anywhere fixed z-50 overflow-y-auto border border-border bg-card p-5 shadow-xl sm:p-6 motion-safe:data-[state=open]:animate-[dialog-in_180ms_ease-out] motion-safe:data-[state=closed]:animate-[dialog-out_150ms_ease-in_both]',
            placement === 'bottom' ? 'inset-x-0 bottom-0 max-h-[82dvh] rounded-t-3xl pb-[max(1.25rem,env(safe-area-inset-bottom))]' :
              'left-1/2 top-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-1/2 rounded-2xl')}
        >
          <div className="flex items-start justify-between gap-2">
            <RadixDialog.Title className="pt-2 text-xl font-extrabold tracking-tight">{title}</RadixDialog.Title>
            <RadixDialog.Close asChild><Button type="button" variant="ghost" iconOnly aria-label={t('Close dialog')} disabled={busy}><X /></Button></RadixDialog.Close>
          </div>
          <RadixDialog.Description className="mb-4 mt-1 text-sm text-muted-foreground">{description}</RadixDialog.Description>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
