import { PrinterIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';

import { DetailSkeleton, ErrorState, PageHeader, PageStack } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useDonationReceipt } from '@/data/hooks';
import { ReceiptSheet } from '@/features/receipts/components/ReceiptSheet';
import '@/features/receipts/receipt.css';
import { paths } from '@/lib/routes';

import { toReceiptSheet } from '../lib/receipt';

/**
 * `/donate/receipt/:paymentId` (follow-up 2026-12-29): the donor's own numbered receipt of one gift, printable on A4 in
 * Bulgarian and English. The database returns only the caller's own receipt; anything else is "not found".
 */
export default function DonationReceiptPage() {
  const { t } = useTranslation();
  const { paymentId } = useParams();
  const receipt = useDonationReceipt(paymentId);

  const header = (
    <div className="receipt-no-print">
      <PageHeader
        title={t('donate.receipt.title')}
        description={receipt.data ? receipt.data.number : undefined}
        backLink={{ to: paths.donate(), label: t('donate.receipt.back') }}
        actions={
          receipt.data ? (
            <Button type="button" onClick={() => window.print()}>
              <PrinterIcon aria-hidden="true" />
              {t('receipts.print')}
            </Button>
          ) : undefined
        }
      />
    </div>
  );

  if (receipt.isPending)
    return (
      <>
        {header}
        <DetailSkeleton />
      </>
    );
  if (receipt.error)
    return (
      <>
        {header}
        <ErrorState error={receipt.error} onRetry={() => void receipt.refetch()} />
      </>
    );

  return (
    <>
      {header}
      <PageStack>
        <ReceiptSheet receipt={toReceiptSheet(receipt.data)} />
      </PageStack>
    </>
  );
}
