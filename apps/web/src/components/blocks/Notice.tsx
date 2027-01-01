import type { ReactNode } from 'react';

import { cn } from '@web/lib/cn';

const TONES = {
  info: 'border-info bg-info-soft text-info-soft-foreground',
  success: 'border-success bg-success-soft text-success-soft-foreground',
  warning: 'border-warning bg-warning-soft text-foreground',
  error: 'border-destructive bg-destructive-soft text-destructive-soft-foreground',
  /** The "Draft text" bar of an unapproved page (M5, the draft gate). */
  draft: 'border-brand-gold-shade bg-gold-soft text-gold-soft-foreground',
} as const;

/**
 * A short message in a box. `live` announces it when it appears after an action: `alert` for an error,
 * `status` otherwise.
 */
export function Notice({
  tone = 'info',
  title,
  live = false,
  children,
}: {
  tone?: keyof typeof TONES;
  title?: string;
  live?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      role={live ? (tone === 'error' ? 'alert' : 'status') : undefined}
      className={cn('rounded-md border-l-4 px-4 py-3 leading-relaxed break-words', TONES[tone])}
    >
      {title ? <p className="font-bold">{title}</p> : null}
      {children}
    </div>
  );
}
