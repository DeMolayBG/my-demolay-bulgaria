import { useTranslation } from 'react-i18next';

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
import { useDonationReport } from '@/data/hooks';
import type { DonationReport } from '@/domain/types/donations';
import { useMoney } from '@/features/dues/lib/money';
import { useFormatters } from '@/i18n/public';
import { paths } from '@/lib/routes';

type MonthRow = DonationReport['months'][number];

/**
 * `/donate/report`: the donation totals for the national readers of payments (payment.read.all). Per month, one-off and
 * monthly apart, with sums and counts; the last twelve months; the monthly donations active now. Aggregates only: no
 * donor is named and no person's giving can be picked out.
 */
export default function DonationsReportPage() {
  const { t } = useTranslation();
  const money = useMoney();
  const fmt = useFormatters();
  const report = useDonationReport();

  const header = (
    <PageHeader
      title={t('donate.report.title')}
      description={t('donate.report.description')}
      backLink={{ to: paths.donate(), label: t('nav.donate') }}
    />
  );

  if (report.isPending)
    return (
      <>
        {header}
        <TableSkeleton />
      </>
    );
  if (report.error)
    return (
      <>
        {header}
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

  return (
    <>
      {header}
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
