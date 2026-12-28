import { FileTextIcon, PlusIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { useCan, usePolicy, useSubject } from '@/auth';
import { DataTable, EmptyState, type DataTableColumn } from '@/components/common';
import { ErrorState } from '@/components/common/ErrorState';
import { DetailSkeleton } from '@/components/common/LoadingSkeletons';
import { PageHeader } from '@/components/common/PageHeader';
import { PageStack } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { useChapterOfficers, useChapters, useCurrentMember, useMinutesList } from '@/data/hooks';
import type { ID } from '@/domain';
import type { MinutesSummary } from '@/domain/types/minutes';
import { ChapterSwitcher } from '@/features/chapter/components/ChapterSwitcher';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { MinutesStatusBadge } from '../components/MinutesStatusBadge';
import { mayDraft } from '../minutesView';

/** `/minutes` (M2e.3): the minutes of one chapter; readers of several chapters pick one. */
export default function MinutesListPage() {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const policy = usePolicy();
  const [params, setParams] = useSearchParams();
  const me = useCurrentMember();
  const chapters = useChapters();

  const readable = (chapters.data ?? []).filter(
    (c) => (c.kind ?? 'chapter') === 'chapter' && policy.can('minutes.read', { chapterId: c.id }),
  );
  const requested = params.get('chapter');
  const home = me.data?.chapterId ?? null;
  const selected =
    requested && readable.some((c) => c.id === requested)
      ? requested
      : home && readable.some((c) => c.id === home)
        ? home
        : (readable[0]?.id ?? null);
  const failed = [me, chapters].find((q) => q.isError);

  const choose = (chapterId: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (chapterId === home) next.delete('chapter');
        else next.set('chapter', chapterId);
        return next;
      },
      { replace: true },
    );

  return (
    <>
      <PageHeader
        title={t('minutes.title')}
        description={t('minutes.description')}
        documentTitle={t('minutes.title')}
      />
      <PageStack>
        {failed ? (
          <ErrorState
            error={failed.error}
            onRetry={() => {
              void me.refetch();
              void chapters.refetch();
            }}
          />
        ) : me.isPending || chapters.isPending ? (
          <DetailSkeleton />
        ) : !selected ? (
          <EmptyState icon={FileTextIcon} title={t('minutes.notFound')} />
        ) : (
          <>
            {readable.length > 1 ? (
              <ChapterSwitcher
                value={selected}
                options={readable.map((c) => ({ id: c.id, label: text(c.name) }))}
                onChange={choose}
              />
            ) : null}
            <MinutesTable key={selected} chapterId={selected} home={selected === home} />
          </>
        )}
      </PageStack>
    </>
  );
}

function MinutesTable({ chapterId, home }: { chapterId: ID; home: boolean }) {
  const { t } = useTranslation();
  const format = useFormatters();
  const navigate = useNavigate();
  const subject = useSubject();
  const grant = useCan('minutes.draft', { chapterId });
  const officers = useChapterOfficers(chapterId);
  const list = useMinutesList({ chapterId });
  const drafter = mayDraft(grant, subject?.userId, officers.data);
  const openDraft = (list.data ?? []).find((m) => m.status === 'draft');

  const columns: DataTableColumn<MinutesSummary>[] = [
    {
      id: 'number',
      header: t('minutes.columns.number'),
      mobile: 'title',
      cell: (m) => t('minutes.numberYear', { number: m.number, year: m.year }),
    },
    {
      id: 'date',
      header: t('minutes.columns.date'),
      cell: (m) => format.date(m.meetingDate),
    },
    {
      id: 'status',
      header: t('minutes.columns.status'),
      cell: (m) => <MinutesStatusBadge status={m.status} />,
    },
    {
      id: 'ballot',
      header: t('minutes.columns.ballot'),
      cell: (m) => t('minutes.ballotCounts', { ...m.ballotCounts }),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {drafter ? (
        <div className="flex flex-wrap items-center gap-3">
          {openDraft ? (
            <Button asChild variant="outline">
              <Link to={paths.minutesDetail(openDraft.id)}>{t('minutes.edit')}</Link>
            </Button>
          ) : (
            <Button asChild>
              <Link to={paths.minutesNew(home ? undefined : { chapter: chapterId })}>
                <PlusIcon aria-hidden="true" />
                {t('minutes.new')}
              </Link>
            </Button>
          )}
          {openDraft ? (
            <p className="text-sm text-muted-foreground">{t('minutes.draftOpen')}</p>
          ) : null}
        </div>
      ) : null}
      <DataTable
        caption={t('minutes.caption')}
        data={list.data}
        columns={columns}
        getRowId={(m) => m.id}
        getRowLabel={(m) => t('minutes.docTitle', { number: m.number, year: m.year })}
        onRowClick={(m) => void navigate(paths.minutesDetail(m.id))}
        isLoading={list.isPending}
        error={list.error}
        onRetry={() => void list.refetch()}
        pageSize={20}
        emptyState={
          <EmptyState
            icon={FileTextIcon}
            title={t('minutes.empty')}
            description={drafter ? t('minutes.emptyDraft') : undefined}
          />
        }
      />
    </div>
  );
}
