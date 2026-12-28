import { SettingsIcon } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useSearchParams } from 'react-router';

import { useSubject } from '@/auth';
import {
  ErrorState,
  PageHeader,
  PageStack,
  ResponsiveTabs,
  TableSkeleton,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ForbiddenError } from '@/data/errors';
import { useChapterPoints, usePointsStatus, usePointsTerms } from '@/data/hooks';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { NationalOverview } from '../components/NationalOverview';
import { PointsOff } from '../components/PointsOff';
import { PointsSwitchCard } from '../components/PointsSwitchCard';
import { PointsTable } from '../components/PointsTable';
import { TermCards } from '../components/TermCards';
import { TermLine } from '../components/TermLine';
import { useOfficerConsole } from '../lib/useOfficerConsole';

type Tab = 'table' | 'terms';

/**
 * `/chapter/points` (M2k.3): the brothers' points of a chapter, open to every member of it. Two tabs: the table of the
 * term (by name or most points first) and the terms with their cycles. A parent goes to his child's page; a national
 * reader without a chapter role sees the per-chapter totals, without names.
 */
export default function ChapterPointsPage() {
  const { t } = useTranslation();
  const subject = useSubject();
  const [params, setParams] = useSearchParams();
  const status = usePointsStatus();
  const enabled = status.data?.enabled === true;
  const chapterId = params.get('chapter') ?? subject?.homeChapterId ?? null;
  const termId = params.get('term');
  const tab: Tab = params.get('tab') === 'terms' ? 'terms' : 'table';
  const parent = subject?.memberType === 'parent';
  const table = useChapterPoints(chapterId, termId, enabled && !parent);
  const { acts } = useOfficerConsole(chapterId, enabled && !parent);

  const header = (
    <PageHeader
      title={t('shell.routes.chapterPoints')}
      description={t('points.chapter.description')}
      actions={
        acts && chapterId ? (
          <Button asChild variant="outline">
            <Link
              to={paths.chapterPointsManage(
                params.get('chapter') ? { chapter: chapterId } : undefined,
              )}
            >
              <SettingsIcon aria-hidden="true" />
              {t('points.manageLink')}
            </Link>
          </Button>
        ) : null
      }
    />
  );

  if (parent) return <Navigate to={paths.points()} replace />;
  if (status.isPending)
    return (
      <>
        {header}
        <TableSkeleton />
      </>
    );
  if (status.error)
    return (
      <>
        {header}
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      </>
    );
  if (!enabled)
    return (
      <>
        {header}
        <PageStack>
          <PointsOff />
          <PointsSwitchCard />
        </PageStack>
      </>
    );
  if (table.error instanceof ForbiddenError && !params.get('chapter'))
    return (
      <>
        {header}
        <NationalOverview />
      </>
    );

  const setParam = (key: string, value: string | null) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );

  return (
    <>
      {header}
      <PageStack>
        {table.error ? (
          <ErrorState error={table.error} onRetry={() => void table.refetch()} />
        ) : !table.data || !chapterId ? (
          <TableSkeleton />
        ) : (
          <ResponsiveTabs
            label={t('points.tabs.label')}
            value={tab}
            onValueChange={(value) => setParam('tab', value === 'table' ? null : value)}
            contentClassName="pt-6"
            tabs={[
              {
                value: 'table',
                label: t('points.tabs.table'),
                content: (
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <TermLine term={table.data.term} />
                      <TermSelect
                        chapterId={chapterId}
                        value={table.data.term?.id ?? null}
                        onChange={(id) => setParam('term', id)}
                      />
                    </div>
                    <PointsTable table={table.data} termId={termId} />
                  </div>
                ),
              },
              {
                value: 'terms',
                label: t('points.tabs.terms'),
                content: <TermCards chapterId={chapterId} />,
              },
            ]}
          />
        )}
      </PageStack>
    </>
  );
}

/** Picks an earlier term of the chapter; shown when there is more than one. */
function TermSelect({
  chapterId,
  value,
  onChange,
}: {
  chapterId: string;
  value: string | null;
  onChange: (termId: string | null) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const id = useId();
  const terms = usePointsTerms(chapterId);
  if (!terms.data || terms.data.length < 2) return null;
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('points.tabs.terms')}</Label>
      <select
        id={id}
        className="h-11 w-full max-w-sm rounded-md border border-input bg-card px-3 text-base focus-ring"
        value={value ?? ''}
        onChange={(event) => {
          const chosen = terms.data.find((x) => x.id === event.target.value);
          onChange(chosen?.current ? null : event.target.value);
        }}
      >
        {terms.data.map((term) => (
          <option key={term.id} value={term.id}>
            {(term.mcName ? text(term.mcName) : t('points.term.noName')) +
              ` (${fmt.date(`${term.startsOn}T12:00:00Z`)})`}
          </option>
        ))}
      </select>
    </div>
  );
}
