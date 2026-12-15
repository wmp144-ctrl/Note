'use client';

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
type Size = 'sm' | 'md' | 'icon' | 'icon-sm';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

const variantClass: Record<Variant, string> = {
  primary:
    'bg-primary text-white shadow-sm hover:bg-primary-strong focus-visible:ring-primary/30 disabled:bg-primary/50',
  secondary:
    'border border-line bg-surface text-ink hover:bg-surface-2 focus-visible:ring-primary/20 disabled:text-muted',
  ghost: 'text-ink hover:bg-surface-2 focus-visible:ring-primary/20 disabled:text-muted',
  danger: 'bg-danger text-white shadow-sm hover:bg-red-800 focus-visible:ring-red-300 disabled:bg-danger/50',
  soft: 'bg-primary-soft text-primary-strong hover:bg-[#d5ece8] focus-visible:ring-primary/20 disabled:opacity-60',
};

const sizeClass: Record<Size, string> = {
  sm: 'h-8 gap-1.5 rounded-lg px-2.5 text-xs',
  md: 'h-9.5 gap-2 rounded-xl px-4 text-sm',
  icon: 'h-9 w-9 rounded-xl',
  'icon-sm': 'h-7.5 w-7.5 rounded-lg',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'md', loading = false, disabled, children, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:opacity-70',
        variantClass[variant],
        sizeClass[size],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
});

export const inputClass =
  'h-9.5 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted/70 shadow-none transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted';

export const labelClass = 'mb-1.5 block text-xs font-medium text-muted';

export const selectClass =
  'h-9.5 w-full rounded-xl border border-line bg-surface px-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';
