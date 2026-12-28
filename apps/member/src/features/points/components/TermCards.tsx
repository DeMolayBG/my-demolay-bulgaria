import { useTranslation } from 'react-i18next';

import {
  EmptyState,
  ErrorState,
  KeyValueList,
  ListSkeleton,
  SectionCard,
} from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { usePointsCycles, usePointsTerms } from '@/data/hooks';
import type { ID } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

import { percent } from '../lib/labels';
import { CycleBar } from './CycleBar';

/**
 * The terms tab (M2k.3, M2k.5): one card per MC term, "a reflection of the MC's work", with the cycles of the term and,
 * for the current one, the weekly plan's score per week. Every brother sees it; percentages only.
 */
export function TermCards({ chapterId }: { chapterId: ID }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const terms = usePointsTerms(chapterId);
  const cycles = usePointsCycles(chapterId);
  if (terms.isPending) return <ListSkeleton />;
  if (terms.error)
    return (
      <ErrorState error={terms.error} onRetry={() => void terms.refetch()} variant="section" />
    );
  if (terms.data.length === 0) return <EmptyState variant="card" title={t('points.terms.empty')} />;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('points.terms.note')}</p>
      {terms.data.map((term) => {
        const live = term.current ? cycles.data : undefined;
        return (
          <SectionCard
            key={term.id}
            title={
              term.mcName
                ? t('points.term.label', { name: text(term.mcName) })
                : t('points.term.noName')
            }
            description={
              <>
                {t('points.term.dates', {
                  from: fmt.date(`${term.startsOn}T12:00:00Z`),
                  to: fmt.date(`${term.closedOn ?? term.endsOn}T12:00:00Z`),
                })}
                {term.closedOn
                  ? ` · ${t('points.term.closedOn', { date: fmt.date(`${term.closedOn}T12:00:00Z`) })}`
                  : null}
              </>
            }
            actions={term.current ? <Badge variant="info">{t('points.term.current')}</Badge> : null}
          >
            <div className="flex flex-col gap-4">
              <KeyValueList
                layout="grid"
                items={[
                  { id: 'total', label: t('points.terms.points'), value: fmt.number(term.total) },
                  {
                    id: 'brothers',
                    label: t('points.terms.brothers'),
                    value: fmt.number(term.scoredBrothers),
                  },
                  {
                    id: 'average',
                    label: t('points.terms.average'),
                    value:
                      term.averagePerBrother === null
                        ? null
                        : fmt.number(term.averagePerBrother, { maximumFractionDigits: 1 }),
                  },
                  {
                    id: 'attendance',
                    label: t('points.terms.attendance'),
                    value: percent(fmt.number, term.officialAttendanceRate),
                  },
                  {
                    id: 'execution',
                    label: t('points.terms.execution'),
                    value: percent(fmt.number, term.executionAverage),
                  },
                ]}
              />
              <CycleBar
                cycles={term.cycles}
                current={live?.term?.cycle ?? null}
                {...(live ? { execution: live.cycles.map((c) => c.executionAverage) } : {})}
              />
              {live && live.weeks.length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-sm font-medium focus-ring">
                    {t('points.cycles.weeks')}
                  </summary>
                  <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                    {live.weeks.map((w) => (
                      <li key={w.weekStart}>
                        {w.score === null
                          ? t('points.cycles.weekNone', { week: `${w.cycle}.${w.week}` })
                          : t('points.cycles.week', {
                              week: `${w.cycle}.${w.week}`,
                              score: percent(fmt.number, w.score),
                            })}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          </SectionCard>
        );
      })}
    </div>
  );
}
