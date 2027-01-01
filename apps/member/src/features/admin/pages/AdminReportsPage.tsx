import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useCan } from '@/auth';
import { PermissionDenied, Section, SegmentedFilter } from '@/components/common';
import { useMessageReports } from '@/data/hooks';

import { ReportDrawer } from '../reports/ReportDrawer';
import { ReportList } from '../reports/ReportList';
import {
  parseReportsQuery,
  serializeReportsQuery,
  type ReportsFilter,
  type ReportsUrlState,
} from '../reports/reportsView';

/**
 * Reports (`/admin/reports`, M2h.7, guard `chat.report.review`): the queue of reported
 * conversations for the system administrators. Rendered inside AdminLayout, which owns the <h1>.
 */
export default function AdminReportsPage() {
  const { t } = useTranslation();
  const allowed = useCan('chat.report.review');
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => parseReportsQuery(params), [params]);
  const list = useMessageReports(state.status);
  const all = useMessageReports('all');

  if (!allowed) return <PermissionDenied variant="section" />;

  const update = (patch: Partial<ReportsUrlState>, options?: { replace?: boolean }) =>
    setParams(serializeReportsQuery({ ...state, ...patch }), options);
  const report = state.report ? (all.data?.find((r) => r.id === state.report) ?? null) : null;

  return (
    <Section title={t('nav.admin.reports')} description={t('chatReports.description')}>
      <SegmentedFilter<ReportsFilter>
        label={t('chatReports.filter')}
        value={state.status}
        onValueChange={(status) => update({ status }, { replace: true })}
        options={(['open', 'closed', 'all'] as const).map((value) => ({
          value,
          label: t(`chatReports.statuses.${value}`),
        }))}
      />
      <ReportList
        reports={list.data}
        isLoading={list.isPending}
        error={list.error}
        onRetry={() => void list.refetch()}
        activeId={state.report}
        onOpen={(id) => update({ report: id })}
      />
      {state.report && (all.data || all.error) ? (
        <ReportDrawer
          key={state.report}
          report={report}
          open
          onClose={() => update({ report: null }, { replace: true })}
        />
      ) : null}
    </Section>
  );
}
