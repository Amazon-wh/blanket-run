import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const buttonVariants = cva('inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold whitespace-normal transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0', {
  variants: {
    variant: {
      default: 'bg-primary text-primary-foreground hover:bg-primary/90',
      outline: 'border border-input bg-card text-foreground hover:bg-muted',
      ghost: 'text-foreground hover:bg-muted',
      destructive: 'bg-destructive text-white hover:bg-destructive/90',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Button({ className, variant, asChild, iconOnly, ...props }: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean; iconOnly?: boolean }) {
  const Component = asChild ? Slot : 'button';
  return <Component data-slot="button" data-variant={variant} data-icon-only={iconOnly || undefined} className={cn(buttonVariants({ variant }), iconOnly && "aspect-square px-0", className)} {...props} />;
}
