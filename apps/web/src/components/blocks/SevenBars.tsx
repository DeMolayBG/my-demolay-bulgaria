import { cn } from '@web/lib/cn';

/** The site's one ornament: seven short gold bars, one for each of the seven precepts. Decoration only. */
export function SevenBars({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" data-testid="seven-bars" className={cn('flex gap-1.5', className)}>
      {Array.from({ length: 7 }, (_, index) => (
        <span key={index} className="h-6 w-1.5 bg-gold" />
      ))}
    </span>
  );
}
