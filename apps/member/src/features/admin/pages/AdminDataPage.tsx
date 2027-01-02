/**
 * The read-only data screen (`/admin/data`, system administrators; owner 2027-01-02). One table at a
 * time: search, chapter and status filters in the URL, 25 rows per page and a CSV export built in the
 * browser. Nothing here writes data; the server writes one audit row per page load and per export.
 * Rendered inside AdminLayout, which owns the page <h1>, so this page starts at <h2>.
 */
import { DatabaseIcon, DownloadIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';

import {
  DataTable,
  EmptyState,
  FilterSelect,
  InfoNotice,
  PageStack,
  SearchInput,
  Section,
  useChapterName,
  type DataTableColumn,
  type FilterOption,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { useChapters, useDataBrowse } from '@/data/hooks';
import {
  DATA_EXPORT_CAP,
  DATA_SEARCH_MAX,
  DATA_TABLE_COLUMNS,
  DATA_TABLE_FILTERS,
  DATA_TABLES,
  type DataRow,
  type DataTable as DataTableKey,
} from '@/domain';
import { useLocale, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { DataExportDialog } from '../data/DataExportDialog';
import {
  parseDataState,
  rowCellText,
  rowId,
  serializeDataState,
  toDataQuery,
  type CellContext,
  type DataUrlState,
} from '../data/dataView';

const ALL = 'all';

export default function AdminDataPage() {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const { text } = useLocalized();
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => parseDataState(params), [params]);
  const query = useMemo(() => toDataQuery(state), [state]);
  const chapters = useChapters();
  const chapterName = useChapterName();
  const browse = useDataBrowse(state.table, query, state.page);
  const [exportOpen, setExportOpen] = useState(false);

  const filters = DATA_TABLE_FILTERS[state.table];
  const tableLabel = t(`dataBrowser.tables.${state.table}`);
  const ctx: CellContext = { t, lang, chapterName: (id) => chapterName(id) };

  const update = (patch: Partial<DataUrlState>) =>
    setParams(serializeDataState({ ...state, ...patch }), { replace: true });
  const changeFilters = (patch: Partial<DataUrlState>) => update({ ...patch, page: 1 });

  const tableOptions: FilterOption<DataTableKey>[] = DATA_TABLES.map((table) => ({
    value: table,
    label: t(`dataBrowser.tables.${table}`),
  }));
  const chapterOptions: FilterOption<string>[] = [
    { value: ALL, label: t('dataBrowser.filters.allChapters') },
    ...(chapters.data ?? []).map((c) => ({ value: c.id, label: text(c.name) })),
  ];
  const statusOptions: FilterOption<string>[] = [
    { value: ALL, label: t('dataBrowser.filters.allStatuses') },
    ...filters.statusValues.map((value) => ({
      value,
      label: t(`dataBrowser.values.${value}`, { defaultValue: value }),
    })),
  ];

  const columns: DataTableColumn<DataRow>[] = DATA_TABLE_COLUMNS[state.table].map(
    (column, index) => ({
      id: column.key,
      header: t(`dataBrowser.columns.${column.key}`),
      mobile: index === 0 ? 'title' : column.kind === 'id' ? 'hidden' : 'default',
      cell: (row) => (
        <span className={column.kind === 'id' ? 'font-mono text-xs' : 'whitespace-nowrap'}>
          {rowCellText(row, column, ctx)}
        </span>
      ),
    }),
  );

  const page = browse.data;
  const total = page?.total;
  const from = page && page.total > 0 ? (page.page - 1) * page.pageSize + 1 : 0;
  const to = page ? Math.min(page.page * page.pageSize, page.total) : 0;

  return (
    <>
      <Section
        title={t('nav.admin.data')}
        description={t('dataBrowser.description')}
        actions={
          <Button variant="outline" disabled={!total} onClick={() => setExportOpen(true)}>
            <DownloadIcon aria-hidden="true" />
            {t('dataBrowser.export.button')}
          </Button>
        }
      >
        <PageStack>
          <InfoNotice tone="neutral">
            {t('dataBrowser.readOnly')}{' '}
            <Link
              to={paths.adminSection('audit')}
              className="font-medium text-primary underline underline-offset-4"
            >
              {t('dataBrowser.auditLink')}
            </Link>
          </InfoNotice>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FilterSelect
              label={t('dataBrowser.filters.table')}
              value={state.table}
              onValueChange={(table) =>
                setParams(serializeDataState({ table, q: '', chapter: '', status: '', page: 1 }), {
                  replace: true,
                })
              }
              options={tableOptions}
            />
            <SearchInput
              key={state.table}
              value={state.q}
              onChange={(q) => changeFilters({ q: q.slice(0, DATA_SEARCH_MAX) })}
              label={t('dataBrowser.filters.search')}
              placeholder={t('dataBrowser.filters.search')}
              showLabel
              debounceMs={400}
            />
            {filters.chapter ? (
              <FilterSelect
                label={t('dataBrowser.filters.chapter')}
                value={state.chapter || ALL}
                onValueChange={(chapter) =>
                  changeFilters({ chapter: chapter === ALL ? '' : chapter })
                }
                options={chapterOptions}
              />
            ) : null}
            <FilterSelect
              label={t('dataBrowser.filters.status')}
              value={state.status || ALL}
              onValueChange={(status) => changeFilters({ status: status === ALL ? '' : status })}
              options={statusOptions}
            />
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {total === undefined ? '' : t('dataBrowser.count', { count: total })}
            {page && page.minorRows > 0
              ? ` ${t('dataBrowser.minorsNote', { count: page.minorRows })}`
              : ''}
          </p>
          <DataTable
            caption={t('dataBrowser.caption', { table: tableLabel, from, to, total: total ?? 0 })}
            data={page?.rows}
            columns={columns}
            getRowId={(row) => rowId(row, 0)}
            isLoading={browse.isPending}
            error={browse.error}
            onRetry={() => void browse.refetch()}
            emptyState={
              <EmptyState
                icon={DatabaseIcon}
                title={t('dataBrowser.states.emptyTitle')}
                description={t('dataBrowser.states.emptyDescription')}
              />
            }
            pagination={
              page
                ? {
                    page: page.page,
                    pageSize: page.pageSize,
                    total: page.total,
                    onPageChange: (next) => update({ page: next }),
                  }
                : undefined
            }
          />
        </PageStack>
      </Section>
      <DataExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        table={state.table}
        query={query}
        total={Math.min(total ?? 0, DATA_EXPORT_CAP)}
        minorRows={page?.minorRows ?? 0}
        cellContext={ctx}
      />
    </>
  );
}
