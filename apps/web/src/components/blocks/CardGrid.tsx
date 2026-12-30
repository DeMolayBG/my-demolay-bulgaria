import type { ReactNode } from 'react';

import { cn } from '@web/lib/cn';

/** A list of cards: one column on a phone, then two, then `columns`. Its children are `Card`s. */
export function CardGrid({ columns = 3, children }: { columns?: 2 | 3 | 4; children: ReactNode }) {
  return (
    <ul
      className={cn(
        'grid gap-4 min-[480px]:grid-cols-2',
        columns === 3 && 'lg:grid-cols-3',
        columns === 4 && 'min-[68.75rem]:grid-cols-4',
      )}
    >
      {children}
    </ul>
  );
}

/**
 * One item of a `CardGrid`. With `href` the title is the link and the whole card is its target.
 * `meta` is a short line under the title (a date, a city).
 */
export function Card({
  title,
  href,
  meta,
  headingLevel = 3,
  children,
}: {
  title: string;
  href?: string;
  meta?: ReactNode;
  headingLevel?: 2 | 3;
  children?: ReactNode;
}) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <li
      className={cn(
        'relative min-w-0 rounded-lg border border-border bg-card p-5',
        href && 'border-t-4 border-t-border focus-within:border-t-gold hover:border-t-gold',
      )}
    >
      <Heading className="text-xl break-words">
        {href ? (
          <a
            href={href}
            className="underline-offset-4 after:absolute after:inset-0 hover:underline"
          >
            {title}
          </a>
        ) : (
          title
        )}
      </Heading>
      {meta ? <p className="mt-1 text-sm text-muted-foreground">{meta}</p> : null}
      {children ? <div className="mt-3 leading-relaxed">{children}</div> : null}
    </li>
  );
}
