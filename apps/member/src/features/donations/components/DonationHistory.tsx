import { useTranslation } from 'react-i18next';

import { DataTable, type DataTableColumn } from '@/components/common';
import type { DonationPayment } from '@/domain/types/donations';
import { useMoney } from '@/features/dues/lib/money';
import { useFormatters } from '@/i18n/public';

/** The own donations, newest first: date, kind and amount. Nobody else's are ever listed. */
export function DonationHistory({ history }: { history: DonationPayment[] }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const money = useMoney();
  const columns: DataTableColumn<DonationPayment>[] = [
    {
      id: 'date',
      header: t('donate.history.date'),
      cell: (p) => fmt.date(`${p.receivedOn}T12:00:00Z`),
      mobile: 'title',
    },
    {
      id: 'kind',
      header: t('donate.history.kind'),
      cell: (p) => t(`donate.history.kinds.${p.kind}`),
    },
    {
      id: 'amount',
      header: t('donate.history.amount'),
      cell: (p) => money.eur(p.amountCents),
      align: 'end',
    },
  ];
  return (
    <DataTable
      data={history}
      columns={columns}
      getRowId={(p) => p.id}
      caption={t('donate.history.caption')}
      emptyState={<p className="p-4 text-sm text-muted-foreground">{t('donate.history.empty')}</p>}
    />
  );
}
