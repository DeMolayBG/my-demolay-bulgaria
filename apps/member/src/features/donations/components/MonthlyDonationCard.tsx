import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfirmDialog, SectionCard } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useCancelMonthlyDonation } from '@/data/hooks';
import type { MonthlyDonation } from '@/domain/types/donations';
import { useMoney } from '@/features/dues/lib/money';
import { useFormatters } from '@/i18n/public';

/** The active monthly donation, with "Stop" behind a confirmation (owner: cancel any time). */
export function MonthlyDonationCard({ monthly }: { monthly: MonthlyDonation }) {
  const { t } = useTranslation();
  const money = useMoney();
  const fmt = useFormatters();
  const cancel = useCancelMonthlyDonation();

  return (
    <SectionCard title={t('donate.monthly.title')}>
      <div className="flex flex-col gap-3">
        <p className="text-base">
          {t('donate.monthly.active', {
            amount: money.eur(monthly.amountCents),
            date: fmt.date(monthly.startedAt),
          })}
        </p>
        <div>
          <ConfirmDialog
            trigger={
              <Button type="button" variant="outline">
                {t('donate.monthly.stop')}
              </Button>
            }
            title={t('donate.monthly.confirmTitle')}
            description={t('donate.monthly.confirmBody')}
            confirmLabel={t('donate.monthly.confirm')}
            cancelLabel={t('donate.monthly.keep')}
            variant="destructive"
            onConfirm={async () => {
              // a refusal keeps the dialog open with the reason in words
              await cancel.mutateAsync(monthly.id);
              toast.success(t('donate.monthly.stopped'));
            }}
          />
        </div>
      </div>
    </SectionCard>
  );
}
