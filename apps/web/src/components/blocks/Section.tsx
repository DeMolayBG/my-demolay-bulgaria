import { type ReactNode, useId } from 'react';

import { cn } from '@web/lib/cn';

/**
 * A band of a page with an `h2`. `layout="split"` puts the title beside the content on wide screens
 * (for text and lists); the default stacks them (for card grids). Alternate `tone` between sections.
 */
export function Section({
  title,
  intro,
  tone = 'white',
  layout = 'stack',
  children,
}: {
  title?: string;
  intro?: ReactNode;
  tone?: 'white' | 'paper';
  layout?: 'stack' | 'split';
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={title ? id : undefined}
      className={cn('py-12 md:py-20', tone === 'paper' ? 'bg-background' : 'bg-card')}
    >
      <div
        className={cn(
          'mx-auto max-w-[72rem] px-4 sm:px-6',
          layout === 'split' && 'md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-12',
        )}
      >
        {title ? (
          <div className={cn(layout === 'stack' ? 'mb-8' : 'mb-6 md:mb-0')}>
            <h2 id={id} className="text-[clamp(1.9rem,3.5vw,2.7rem)] break-words">
              {title}
            </h2>
            {intro ? <p className="mt-3 max-w-[42rem] leading-relaxed">{intro}</p> : null}
          </div>
        ) : null}
        <div className={cn('min-w-0', layout === 'split' && !title && 'md:col-start-2')}>
          {children}
        </div>
      </div>
    </section>
  );
}
