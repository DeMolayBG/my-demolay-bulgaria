import type { ReactNode } from 'react';

import { cn } from '@web/lib/cn';

export type ActionVariant = 'primary' | 'secondary' | 'onDark';

const VARIANTS: Record<ActionVariant, string> = {
  /** Crown Gold: the one main action of a view. */
  primary:
    'border-gold bg-gold text-gold-foreground hover:border-brand-gold-shade hover:bg-brand-gold-shade',
  /** On white or paper. */
  secondary: 'border-primary text-primary hover:bg-secondary',
  /** On Oxford Blue or a photo. */
  onDark: 'border-white/70 text-white hover:border-white hover:bg-white/10',
};

/** The look of a button, for links and real buttons alike. */
export function actionClass(variant: ActionVariant): string {
  return cn(
    'inline-flex min-h-11 items-center justify-center rounded-md border-2 px-5 py-2 text-center text-[0.95rem] font-bold',
    VARIANTS[variant],
  );
}

/** A link that looks like a button. A plain `<a>`, so `/join` gets its own security policy. */
export function ActionLink({
  href,
  variant = 'primary',
  className,
  children,
}: {
  href: string;
  variant?: ActionVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a href={href} className={cn(actionClass(variant), className)}>
      {children}
    </a>
  );
}
