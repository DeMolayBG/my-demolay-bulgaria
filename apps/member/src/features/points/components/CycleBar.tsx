import { useTranslation } from 'react-i18next';

import { useFormatters } from '@/i18n/public';
import { cn } from '@/lib/utils';

import { percent } from '../lib/labels';

/**
 * The four 12-week cycles of a term (M2k.5) as a labelled list of bars: points per cycle, the current one marked.
 * A list, not a chart, so a screen reader reads every value.
 */
export function CycleBar({
  cycles,
  current,
  execution,
}: {
  cycles: readonly number[];
  current?: number | null;
  /** The weekly plan's average per cycle (0..1, null when nothing was planned). */
  execution?: ReadonlyArray<number | null>;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const max = Math.max(1, ...cycles);
  return (
    <ul aria-label={t('points.cycles.caption')} className="grid gap-2 sm:grid-cols-4">
      {cycles.map((value, index) => {
        const n = index + 1;
        const share = Math.max(0, value) / max;
        return (
          <li
            key={n}
            className={cn(
              'flex flex-col gap-1 rounded-md border p-3',
              current === n && 'border-primary',
            )}
            aria-current={current === n ? 'step' : undefined}
          >
            <span className="text-xs text-muted-foreground">{t('points.cycles.item', { n })}</span>
            <span className="text-lg font-semibold tabular-nums-lining">{fmt.number(value)}</span>
            <span aria-hidden="true" className="h-1.5 w-full rounded-full bg-muted">
              <span
                className="block h-1.5 rounded-full bg-primary"
                style={{ width: `${Math.round(share * 100)}%` }}
              />
            </span>
            {execution ? (
              <span className="text-xs text-muted-foreground">
                {t('points.terms.execution')}: {percent(fmt.number, execution[index] ?? null)}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
