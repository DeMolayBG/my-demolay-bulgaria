import { FlagIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { DateTime, EmptyState, ErrorState, ListSkeleton } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import type { ID, MessageReport } from '@/domain';
import { cn } from '@/lib/utils';

import { useReportKindLabel } from './reportLabels';

export interface ReportListProps {
  reports: MessageReport[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  activeId: ID | null;
  onOpen: (id: ID) => void;
}

/** The queue: kind, reason, time and status. Never a message body and never a name. */
export function ReportList({
  reports,
  isLoading,
  error,
  onRetry,
  activeId,
  onOpen,
}: ReportListProps) {
  const { t } = useTranslation();
  const kindLabel = useReportKindLabel();
  if (isLoading) return <ListSkeleton rows={4} label={t('chatReports.list.label')} />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!reports || reports.length === 0) {
    return (
      <EmptyState
        variant="compact"
        icon={FlagIcon}
        title={t('chatReports.list.emptyTitle')}
        description={t('chatReports.list.emptyDescription')}
      />
    );
  }
  return (
    <ul aria-label={t('chatReports.list.label')} className="flex flex-col gap-2">
      {reports.map((report) => (
        <li key={report.id}>
          <button
            type="button"
            onClick={() => onOpen(report.id)}
            aria-current={report.id === activeId ? 'true' : undefined}
            className={cn(
              'flex min-h-11 w-full flex-col gap-1 rounded-lg border bg-card px-3 py-2 text-start',
              'hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            )}
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{kindLabel(report)}</span>
              <Badge variant={report.status === 'open' ? 'warning' : 'neutral'}>
                {t(`chatReports.statuses.${report.status}`)}
              </Badge>
            </span>
            <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {t(`chat.report.reasons.${report.reason}`)}
                {report.messageId !== null ? ` · ${t('chatReports.list.message')}` : ''}
              </span>
              <DateTime value={report.createdAt} format="dateTime" />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
