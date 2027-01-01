import { useId } from 'react';

import { ActionLink } from './ActionLink';
import { SevenBars } from './SevenBars';

/** The band that asks for the next step: one gold action, and a quieter second one if needed. */
export function CallToAction({
  title,
  text,
  action,
  secondary,
}: {
  title: string;
  text?: string;
  action: { href: string; label: string };
  secondary?: { href: string; label: string };
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="bg-brand-oxford py-12 text-white md:py-16 [&_:focus-visible]:outline-gold"
    >
      <div className="mx-auto flex max-w-[72rem] flex-col gap-6 px-4 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <SevenBars className="mb-4" />
          <h2 id={id} className="text-[clamp(1.9rem,3.5vw,2.7rem)] break-words">
            {title}
          </h2>
          {text ? <p className="mt-3 max-w-[36rem] leading-relaxed">{text}</p> : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-3">
          <ActionLink href={action.href}>{action.label}</ActionLink>
          {secondary ? (
            <ActionLink href={secondary.href} variant="onDark">
              {secondary.label}
            </ActionLink>
          ) : null}
        </div>
      </div>
    </section>
  );
}
