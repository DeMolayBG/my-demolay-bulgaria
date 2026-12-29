import { BanknoteIcon, MegaphoneIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { useCan } from '@/auth';

import {
  DataTable,
  ErrorState,
  KeyValueList,
  PageHeader,
  PageStack,
  SectionCard,
  TableSkeleton,
  type DataTableColumn,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { useDonationReport } from '@/data/hooks';
import type { DonationReport, NamedDonor } from '@/domain/types/donations';
import { useMoney } from '@/features/dues/lib/money';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { RecordTransferDialog } from '../components/RecordTransferDialog';

type MonthRow = DonationReport['months'][number];
const NATIONAL = { chapterId: null, level: 'national' } as const;

/**
 * `/donate/report`: the donation totals for the national readers of payments (payment.read.all). Per month, one-off and
 * monthly apart, with sums and counts; the last twelve months; the monthly donations active now. By name only the donors
 * who chose to be named (follow-up 2026-12-29); everyone else is in the aggregates only. The national recorders of
 * payments (payment.record) book bank transfers from here.
 */
export default function DonationsReportPage() {
  const { t } = useTranslation();
  const money = useMoney();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const report = useDonationReport();
  const records = useCan('payment.record', NATIONAL);
  const [recording, setRecording] = useState(false);

  const header = (
    <PageHeader
      title={t('donate.report.title')}
      description={t('donate.report.description')}
      backLink={{ to: paths.donate(), label: t('nav.donate') }}
      actions={
        <>
          {records && (
            <Button type="button" onClick={() => setRecording(true)}>
              <BanknoteIcon aria-hidden="true" />
              {t('donate.report.recordTransfer')}
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to={paths.donationCampaigns()}>
              <MegaphoneIcon aria-hidden="true" />
              {t('donate.report.campaignsLink')}
            </Link>
          </Button>
        </>
      }
    />
  );
  const dialog = records ? (
    <RecordTransferDialog open={recording} onOpenChange={setRecording} />
  ) : null;

  if (report.isPending)
    return (
      <>
        {header}
        {dialog}
        <TableSkeleton />
      </>
    );
  if (report.error)
    return (
      <>
        {header}
        {dialog}
        <ErrorState error={report.error} onRetry={() => void report.refetch()} />
      </>
    );

  const data = report.data;
  const cell = (cents: number, count: number) => (
    <span className="flex flex-col items-end">
      <span>{money.eur(cents)}</span>
      <span className="text-xs text-muted-foreground">{t('donate.report.count', { count })}</span>
    </span>
  );
  const columns: DataTableColumn<MonthRow>[] = [
    {
      id: 'month',
      header: t('donate.report.month'),
      cell: (m) => fmt.monthYear(`${m.month}T12:00:00Z`),
      mobile: 'title',
    },
    {
      id: 'oneOff',
      header: t('donate.report.oneOff'),
      cell: (m) => cell(m.oneOffCents, m.oneOffCount),
      align: 'end',
    },
    {
      id: 'monthly',
      header: t('donate.report.monthly'),
      cell: (m) => cell(m.monthlyCents, m.monthlyCount),
      align: 'end',
    },
    {
      id: 'total',
      header: t('donate.report.total'),
      cell: (m) => money.eur(m.oneOffCents + m.monthlyCents),
      align: 'end',
    },
  ];
  const totals = data.totals;
  const any = totals.oneOffCount + totals.monthlyCount > 0;
  const namedColumns: DataTableColumn<NamedDonor>[] = [
    {
      id: 'name',
      header: t('donate.report.name'),
      cell: (d) => text(d.displayName),
      mobile: 'title',
    },
    { id: 'chapter', header: t('donate.report.chapter'), cell: (d) => text(d.chapterName) },
    {
      id: 'total',
      header: t('donate.report.total'),
      cell: (d) => cell(d.totalCents, d.count),
      align: 'end',
    },
    {
      id: 'last',
      header: t('donate.report.last'),
      cell: (d) => fmt.date(`${d.lastOn}T12:00:00Z`),
    },
    {
      id: 'monthly',
      header: t('donate.report.monthly'),
      cell: (d) => (d.monthlyActive ? t('donate.report.yes') : t('donate.report.no')),
    },
  ];

  return (
    <>
      {header}
      {dialog}
      <PageStack>
        <SectionCard title={t('donate.report.totalsTitle')}>
          <KeyValueList
            items={[
              {
                label: t('donate.report.oneOff'),
                value: `${money.eur(totals.oneOffCents)} · ${t('donate.report.count', { count: totals.oneOffCount })}`,
              },
              {
                label: t('donate.report.monthly'),
                value: `${money.eur(totals.monthlyCents)} · ${t('donate.report.count', { count: totals.monthlyCount })}`,
              },
              {
                label: t('donate.report.total'),
                value: `${money.eur(totals.oneOffCents + totals.monthlyCents)} · ${t('donate.report.donors', { count: totals.donors })}`,
              },
            ]}
          />
          <p className="mt-3 text-sm text-muted-foreground">
            {t('donate.report.active', {
              count: data.activeMonthly.count,
              amount: money.eur(data.activeMonthly.monthlyCents),
            })}
          </p>
          {totals.transferCount > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              {t('donate.report.transfers', {
                count: totals.transferCount,
                amount: money.eur(totals.transferCents),
              })}
            </p>
          )}
        </SectionCard>
        <SectionCard
          title={t('donate.report.namedTitle')}
          description={t('donate.report.namedDescription')}
          flush
        >
          <DataTable
            data={data.named}
            columns={namedColumns}
            getRowId={(d) => d.userId}
            caption={t('donate.report.namedCaption')}
            emptyState={
              <p className="p-4 text-sm text-muted-foreground">{t('donate.report.namedEmpty')}</p>
            }
          />
        </SectionCard>
        <DataTable
          data={any ? data.months : []}
          columns={columns}
          getRowId={(m) => m.month}
          caption={t('donate.report.caption')}
          emptyState={
            <p className="p-4 text-sm text-muted-foreground">{t('donate.report.empty')}</p>
          }
        />
      </PageStack>
    </>
  );
}
