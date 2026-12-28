import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import {
  DataTable,
  DateTime,
  EmptyState,
  FilterSelect,
  PageHeader,
  type DataTableColumn,
} from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { useApplications } from '@/data/hooks';
import { APPLICATION_STATUSES, type ApplicationStatus, type ApplicationSummary } from '@/domain';
import { useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { applicantName, statusTone } from '../applicationView';

type StatusFilter = ApplicationStatus | 'all';

/** The Chairman's applications (M2h.10): newest first, filtered by status. */
export default function ApplicationsPage() {
  const { t } = useTranslation();
  const { lang, text } = useLocalized();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const raw = params.get('status');
  const status: StatusFilter = APPLICATION_STATUSES.find((s) => s === raw) ?? 'all';
  const query = useApplications(status === 'all' ? {} : { status });

  const columns: DataTableColumn<ApplicationSummary>[] = [
    {
      id: 'name',
      header: t('apply.list.columns.name'),
      mobile: 'title',
      cell: (a) => applicantName(a, lang) ?? t('apply.list.removed'),
    },
    {
      id: 'status',
      header: t('apply.list.columns.status'),
      cell: (a) => <Badge variant={statusTone(a.status)}>{t(`apply.status.${a.status}`)}</Badge>,
    },
    { id: 'age', header: t('apply.list.columns.age'), cell: (a) => a.age ?? '—' },
    {
      id: 'chapter',
      header: t('apply.list.columns.chapter'),
      cell: (a) => text(a.chapterName),
    },
    {
      id: 'submitted',
      header: t('apply.list.columns.submitted'),
      cell: (a) => <DateTime value={a.submittedAt} />,
    },
  ];

  return (
    <>
      <PageHeader title={t('apply.list.title')} description={t('apply.list.description')} />
      <DataTable
        data={query.data}
        columns={columns}
        getRowId={(a) => a.id}
        caption={t('apply.list.caption')}
        isLoading={query.isPending}
        error={query.error}
        onRetry={() => void query.refetch()}
        onRowClick={(a) => void navigate(paths.applicationDetail(a.id))}
        toolbar={
          <FilterSelect<StatusFilter>
            label={t('apply.list.status')}
            value={status}
            onValueChange={(next) =>
              setParams(next === 'all' ? {} : { status: next }, { replace: true })
            }
            options={[
              { value: 'all', label: t('apply.list.all') },
              ...APPLICATION_STATUSES.map((s) => ({ value: s, label: t(`apply.status.${s}`) })),
            ]}
          />
        }
        emptyState={
          <EmptyState
            title={status === 'all' ? t('apply.list.empty') : t('apply.list.emptyFiltered')}
          />
        }
      />
    </>
  );
}
