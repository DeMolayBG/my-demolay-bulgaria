import { ReceiptTextIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';

import { DataTable, type DataTableColumn } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useIssueDonationReceipt } from '@/data/hooks';
import type { DonationPayment } from '@/domain/types/donations';
import { useMoney } from '@/features/dues/lib/money';
import { useFormatters } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { useDonorVoice } from '../lib/voice';

/**
 * The own donations, newest first: date, kind, how they came (card or a bank transfer the treasurer recorded), amount and
 * the receipt (open it, or ask for it once). Nobody else's are ever listed.
 */
export function DonationHistory({ history }: { history: DonationPayment[] }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const money = useMoney();
  const voice = useDonorVoice();
  const issue = useIssueDonationReceipt();
  const navigate = useNavigate();

  const getReceipt = async (paymentId: string) => {
    try {
      await issue.mutateAsync(paymentId);
      void navigate(paths.donationReceipt(paymentId));
    } catch (error) {
      const { key, params } = errorMessageKey(error);
      toast.error(t(key, params));
    }
  };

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
      id: 'method',
      header: t('donate.history.method'),
      cell: (p) => t(`donate.history.methods.${p.method}`),
    },
    {
      id: 'amount',
      header: t('donate.history.amount'),
      cell: (p) => money.eur(p.amountCents),
      align: 'end',
    },
    {
      id: 'receipt',
      header: t('donate.history.receipt'),
      cell: (p) =>
        p.receiptNumber ? (
          <Link
            to={paths.donationReceipt(p.id)}
            className="inline-flex min-h-11 items-center gap-1 underline underline-offset-4"
          >
            <ReceiptTextIcon aria-hidden="true" className="size-4" />
            {t('donate.history.receiptFor', { number: p.receiptNumber })}
          </Link>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={issue.isPending}
            onClick={() => void getReceipt(p.id)}
          >
            {t('donate.history.getReceipt', voice)}
          </Button>
        ),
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
