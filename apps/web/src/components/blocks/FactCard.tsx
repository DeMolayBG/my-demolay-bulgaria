import type { ReactNode } from 'react';

/**
 * One figure: a gold numeral on Oxford Blue with what it counts. `note` carries the source or the
 * period. A list of them goes in a `CardGrid`-like wrapper of the page's choice.
 */
export function FactCard({
  value,
  label,
  note,
}: {
  value: string;
  label: string;
  note?: ReactNode;
}) {
  return (
    <div className="rounded-lg bg-brand-oxford p-6 text-white">
      <p className="font-display text-[2.4rem] leading-none break-words text-gold">{value}</p>
      <p className="mt-2 leading-snug font-bold">{label}</p>
      {note ? <p className="mt-2 text-sm text-white/85">{note}</p> : null}
    </div>
  );
}
