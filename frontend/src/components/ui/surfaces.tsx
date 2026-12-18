import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section data-slot="card" className={cn('rounded-2xl border border-border bg-card text-card-foreground shadow-sm', className)} {...props} />;
}

export function Badge({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="badge" className={cn('inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-semibold leading-snug', className)} {...props} />;
}

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input data-slot="input" className={cn('min-h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 py-2 text-base shadow-xs', className)} {...props} />;
}

export function Alert({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert" className={cn('rounded-xl border border-border bg-muted p-3 text-sm', className)} {...props} />;
}
