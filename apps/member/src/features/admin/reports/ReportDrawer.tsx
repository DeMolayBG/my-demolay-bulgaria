import { BookOpenIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { DateTime, InfoNotice, KeyValueList, SideDrawer } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useReadReported } from '@/data/hooks';
import type { MessageReport, ReportedConversation as ReportedData } from '@/domain';

import { CloseReportDialog } from './CloseReportDialog';
import { useReportKindLabel } from './reportLabels';
import { ReportedConversation } from './ReportedConversation';

export interface ReportDrawerProps {
  report: MessageReport | null;
  open: boolean;
  onClose: () => void;
}

/**
 * One report: the facts and the reporter's note. The conversation is read only when the reviewer
 * presses "Read the conversation" (one audit entry per load, never on open and never cached).
 */
export function ReportDrawer({ report, open, onClose }: ReportDrawerProps) {
  const { t } = useTranslation();
  const kindLabel = useReportKindLabel();
  const read = useReadReported();
  const [data, setData] = useState<ReportedData | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);

  const load = async (before?: number) => {
    if (!report) return;
    try {
      const result = await read.mutateAsync({ reportId: report.id, before });
      setData((current) =>
        before !== undefined && current
          ? { ...result, messages: [...current.messages, ...result.messages] }
          : result,
      );
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  const oldest = data ? Math.min(...data.messages.map((m) => m.id)) : undefined;

  return (
    <SideDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setData(null);
          onClose();
        }
      }}
      title={t('chatReports.drawer.title')}
      size="lg"
      footer={
        report?.status === 'open' ? (
          <Button onClick={() => setCloseOpen(true)}>{t('chatReports.drawer.close')}</Button>
        ) : undefined
      }
    >
      {!report ? (
        <p className="text-sm text-muted-foreground">{t('chatReports.drawer.notFound')}</p>
      ) : (
        <div className="flex flex-col gap-5">
          <KeyValueList
            items={[
              { id: 'kind', label: t('chatReports.drawer.kind'), value: kindLabel(report) },
              {
                id: 'reason',
                label: t('chatReports.drawer.reason'),
                value: t(`chat.report.reasons.${report.reason}`),
              },
              {
                id: 'status',
                label: t('chatReports.drawer.status'),
                value: t(`chatReports.statuses.${report.status}`),
              },
              {
                id: 'reported',
                label: t('chatReports.drawer.reported'),
                value: <DateTime value={report.createdAt} format="dateTime" />,
              },
              {
                id: 'note',
                label: t('chatReports.drawer.note'),
                value: report.note ?? t('chatReports.drawer.noNote'),
              },
              {
                id: 'outcome',
                label: t('chatReports.drawer.outcome'),
                value: report.outcome ? t(`chatReports.close.outcomes.${report.outcome}`) : '',
                hidden: !report.outcome,
              },
              {
                id: 'outcomeNote',
                label: t('chatReports.drawer.outcomeNote'),
                value: report.outcomeNote ?? '',
                hidden: !report.outcomeNote,
              },
              {
                id: 'closedAt',
                label: t('chatReports.drawer.closedAt'),
                value: report.closedAt ? (
                  <DateTime value={report.closedAt} format="dateTime" />
                ) : (
                  ''
                ),
                hidden: !report.closedAt,
              },
            ]}
          />
          <InfoNotice
            tone="warning"
            action={
              <Button onClick={() => void load()} disabled={read.isPending}>
                {read.isPending ? (
                  <Spinner aria-hidden="true" />
                ) : (
                  <BookOpenIcon aria-hidden="true" />
                )}
                {data ? t('chatReports.drawer.readAgain') : t('chatReports.drawer.read')}
              </Button>
            }
          >
            {t('chatReports.drawer.readNotice')}
          </InfoNotice>
          {data ? (
            <>
              <ReportedConversation data={data} />
              {data.hasMore && oldest !== undefined ? (
                <Button
                  variant="outline"
                  className="min-h-11 self-center"
                  onClick={() => void load(oldest)}
                  disabled={read.isPending}
                >
                  {t('chatReports.drawer.loadOlder')}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      )}
      {report ? (
        <CloseReportDialog open={closeOpen} onOpenChange={setCloseOpen} reportId={report.id} />
      ) : null}
    </SideDrawer>
  );
}
