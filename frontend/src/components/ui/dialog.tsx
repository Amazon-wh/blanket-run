import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Button } from './button';

export function Dialog({ open, onClose, title, description, busy, children }: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  busy?: boolean;
  children: ReactNode;
}) {
  const returnFocus = useRef<HTMLElement | null>(null);

  return (
    <RadixDialog.Root open={open} onOpenChange={(value) => { if (!value && !busy) onClose(); }}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-foreground/45 backdrop-blur-[2px] motion-safe:data-[state=open]:animate-[fade-in_150ms_ease-out]" />
        <RadixDialog.Content
          onOpenAutoFocus={() => { returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const trigger = returnFocus.current;
            (trigger?.isConnected ? trigger : document.getElementById('workspace-main'))?.focus({ preventScroll: true });
          }}
          className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-1/2 overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-6 motion-safe:data-[state=open]:animate-[fade-in_180ms_ease-out]"
        >
          <div className="flex items-start justify-between gap-2">
            <RadixDialog.Title className="pt-2 text-xl font-extrabold tracking-tight">{title}</RadixDialog.Title>
            <RadixDialog.Close asChild><Button type="button" variant="ghost" aria-label="Close dialog" className="px-3" disabled={busy}><X /></Button></RadixDialog.Close>
          </div>
          <RadixDialog.Description className="mb-4 mt-1 text-sm text-muted-foreground">{description}</RadixDialog.Description>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
