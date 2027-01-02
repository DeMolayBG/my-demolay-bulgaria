import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import { useCan } from '@/auth';
import {
  DataTable,
  DateTime,
  EmptyState,
  FilterSelect,
  PageHeader,
  SegmentedFilter,
  type DataTableColumn,
} from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useChapters, useEnquiries } from '@/data/hooks';
import type { EnquiryStatus, EnquirySummary } from '@/data/repositories';
import { useAllLanguages, useLocalized } from '@/i18n/public';
import { clock } from '@/lib/clock';
import { paths } from '@/lib/routes';

import { enquirerLabel, enquiryName, waitingDays } from '../enquiryView';

const STATUSES: readonly EnquiryStatus[] = ['new', 'answered', 'closed'];
const ALL = 'all';

/** The inbox of the public website's enquiries (M5.7): New, Answered and Closed, newest first. */
export default function EnquiriesPage() {
  const { t } = useTranslation();
  useAllLanguages();
  const { text } = useLocalized();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = STATUSES.find((s) => s === params.get('status')) ?? 'new';
  // only the national offices see more than one chapter
  const national = useCan('enquiry.manage', { chapterId: null, level: 'national' });
  const chapterId = (national && params.get('chapter')) || undefined;
  const query = useEnquiries({ status, ...(chapterId && { chapterId }) });
  const chapters = useChapters({ enabled: national });
  const newCount = query.data?.pages[0]?.newCount;

  const show = (next: { status: EnquiryStatus; chapter: string | undefined }) =>
    setParams(
      {
        ...(next.status !== 'new' && { status: next.status }),
        ...(next.chapter && { chapter: next.chapter }),
      },
      { replace: true },
    );

  const columns: DataTableColumn<EnquirySummary>[] = [
    {
      id: 'name',
      header: t('enquiries.list.columns.name'),
      mobile: 'title',
      cell: (e) => enquiryName(e),
    },
    {
      id: 'enquirer',
      header: t('enquiries.list.columns.enquirer'),
      cell: (e) => enquirerLabel(t, e),
    },
    {
      id: 'chapter',
      header: t('enquiries.list.columns.chapter'),
      cell: (e) => (e.chapterName ? text(e.chapterName) : t('enquiries.noChapter')),
    },
    {
      id: 'received',
      header: t('enquiries.list.columns.received'),
      cell: (e) => <DateTime value={e.createdAt} />,
    },
    ...(status === 'new'
      ? [
          {
            id: 'waiting',
            header: t('enquiries.list.columns.waiting'),
            cell: (e: EnquirySummary) => {
              const days = waitingDays(e, clock.now());
              return days === null ? (
                '—'
              ) : (
                <Badge variant="warning">{t('enquiries.list.waiting', { count: days })}</Badge>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader title={t('enquiries.list.title')} description={t('enquiries.list.description')} />
      <DataTable
        data={query.data?.pages.flatMap((page) => page.items)}
        columns={columns}
        getRowId={(e) => e.id}
        caption={t('enquiries.list.caption')}
        isLoading={query.isPending}
        error={query.error}
        onRetry={() => void query.refetch()}
        onRowClick={(e) => void navigate(paths.enquiryDetail(e.id))}
        toolbar={
          <>
            <SegmentedFilter<EnquiryStatus>
              label={t('enquiries.list.tabs')}
              value={status}
              onValueChange={(next) => show({ status: next, chapter: chapterId })}
              options={STATUSES.map((s) => ({
                value: s,
                label: t(`enquiries.list.status.${s}`),
                ...(s === 'new' && newCount !== undefined && { count: newCount }),
              }))}
            />
            {national ? (
              <FilterSelect<string>
                label={t('enquiries.list.chapter')}
                value={chapterId ?? ALL}
                onValueChange={(next) => show({ status, chapter: next === ALL ? undefined : next })}
                options={[
                  { value: ALL, label: t('enquiries.list.allChapters') },
                  ...(chapters.data ?? [])
                    .filter((c) => (c.kind ?? 'chapter') === 'chapter' && c.status === 'active')
                    .map((c) => ({ value: c.id, label: text(c.name) })),
                ]}
              />
            ) : null}
          </>
        }
        emptyState={<EmptyState title={t(`enquiries.list.empty.${status}`)} />}
      />
      {query.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <Button
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('enquiries.list.loadMore')}
          </Button>
        </div>
      ) : null}
    </>
  );
}
