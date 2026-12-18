import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { buttonVariants } from './button';

export function Sheet({ open, onOpenChange, trigger, title, children }: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  trigger: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-foreground/40 backdrop-blur-[2px] motion-safe:data-[state=open]:animate-[fade-in_160ms_ease-out]" />
        <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 w-[min(22rem,100vw)] overflow-y-auto border-r border-border bg-card p-5 shadow-xl motion-safe:data-[state=open]:animate-[sheet-in_220ms_ease-out]">
          <div className="mb-5 flex items-center justify-between gap-3">
            <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>
            <Dialog.Close className={buttonVariants({ variant: 'ghost' })} aria-label="Close menu"><X /></Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
