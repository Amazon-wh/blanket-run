import * as Dialog from '@radix-ui/react-dialog';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { buttonVariants } from './button';

export function Sheet({ open, onOpenChange, trigger, title, children, footer }: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  trigger: ReactNode;
  title: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-foreground/40 backdrop-blur-[2px] motion-safe:data-[state=open]:animate-[fade-in_160ms_ease-out] motion-safe:data-[state=closed]:animate-[fade-out_140ms_ease-in_both]" />
        <Dialog.Content aria-describedby={undefined} className="workspace-controls fixed inset-y-0 right-0 z-50 flex w-[min(24rem,100vw)] flex-col border-l border-border bg-card shadow-xl motion-safe:data-[state=open]:animate-[sheet-in_220ms_ease-out] motion-safe:data-[state=closed]:animate-[sheet-out_170ms_ease-in_both]">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3">
            <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>
            <Dialog.Close data-slot="button" data-icon-only="true" className={buttonVariants({ variant: 'ghost' })} aria-label={t('Close menu')}><X aria-hidden /></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
          <div className="shrink-0 border-t border-border px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
