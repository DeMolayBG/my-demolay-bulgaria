import { BarChart3Icon, MegaphoneIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { useCan } from '@/auth';
import {
  DetailSkeleton,
  ErrorState,
  InfoNotice,
  PageHeader,
  PageStack,
  SectionCard,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { cardPaymentsAvailable, cardPaymentsBuildSwitch } from '@/config/foundation';
import { useMyDonations } from '@/data/hooks';
import type { MyDonations } from '@/domain/types/donations';
import { BankDetails } from '@/features/dues/components/BankDetails';
import { useCheckoutReturn } from '@/features/dues/lib/checkoutReturn';
import { useMoney } from '@/features/dues/lib/money';
import { paths } from '@/lib/routes';

import { CampaignConsentCard } from '../components/CampaignConsentCard';
import { DonateForm } from '../components/DonateForm';
import { DonationHistory } from '../components/DonationHistory';
import { DonorChoicesCard } from '../components/DonorChoicesCard';
import { MonthlyDonationCard } from '../components/MonthlyDonationCard';
import { useDonorVoice } from '../lib/voice';

const NATIONAL = { chapterId: null, level: 'national' } as const;

/**
 * The donor's choices, shown once and above the form (they used to show twice: in the form and in their own card). The
 * card saves them on its own (and resets the draft to what was saved); a donation started with unsaved changes saves them
 * with it, as before. Not keyed on the saved choices, so saving them never resets the amount picked in the form.
 */
function ChoicesAndForm({ data, cardAvailable }: { data: MyDonations; cardAvailable: boolean }) {
  const { t } = useTranslation();
  const voice = useDonorVoice();
  const [choices, setChoices] = useState(data.preferences);
  return (
    <>
      <DonorChoicesCard preferences={data.preferences} draft={choices} onDraftChange={setChoices} />
      <SectionCard title={t('donate.form.title', voice)}>
        <DonateForm
          limits={data.limits}
          cardAvailable={cardAvailable}
          monthlyActive={data.monthly !== null}
          preferences={data.preferences}
          choices={choices}
        />
      </SectionCard>
    </>
  );
}

/**
 * `/donate` (owner, 2026-12-29: "each user can donate through their log in"). Every signed-in account gives once or every
 * month by card, sees and stops its own monthly donation, and reads its own history; nobody else's giving is ever shown.
 * While card payments are off the page gives the Foundation's bank details instead. The national readers of payments get a
 * link to the totals and the campaign list. Follow-up (2026-12-29): the donor's choices (named to the treasurer,
 * receipts), the receipts of the history, transfers the treasurer recorded, and the separate fundraising-contact consent.
 */
export default function DonatePage() {
  const { t } = useTranslation();
  const money = useMoney();
  const voice = useDonorVoice();
  const readsTotals = useCan('payment.read.all', NATIONAL);
  const donations = useMyDonations();
  const checkout = useCheckoutReturn();

  const header = (
    <PageHeader
      title={t('nav.donate')}
      description={t('donate.description', voice)}
      actions={
        readsTotals ? (
          <>
            <Button asChild variant="outline">
              <Link to={paths.donationsReport()}>
                <BarChart3Icon aria-hidden="true" />
                {t('donate.reportLink')}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={paths.donationCampaigns()}>
                <MegaphoneIcon aria-hidden="true" />
                {t('donate.report.campaignsLink')}
              </Link>
            </Button>
          </>
        ) : undefined
      }
    />
  );

  if (donations.isPending)
    return (
      <>
        {header}
        <DetailSkeleton />
      </>
    );
  if (donations.error)
    return (
      <>
        {header}
        <ErrorState error={donations.error} onRetry={() => void donations.refetch()} />
      </>
    );

  const data = donations.data;
  const cardAvailable = cardPaymentsAvailable(cardPaymentsBuildSwitch(), data.paymentProvider);

  return (
    <>
      {header}
      <PageStack>
        {checkout && (
          <InfoNotice role="status" tone={checkout === 'success' ? 'success' : 'neutral'}>
            {checkout === 'success'
              ? t('donate.checkout.success', voice)
              : t('donate.checkout.cancelled')}
          </InfoNotice>
        )}
        <InfoNotice tone="neutral">{t('donate.privacy', voice)}</InfoNotice>
        {data.monthly && <MonthlyDonationCard monthly={data.monthly} />}
        <ChoicesAndForm data={data} cardAvailable={cardAvailable} />
        {!cardAvailable && (
          <SectionCard title={t('donate.bank.title')}>
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">{t('donate.bank.intro', voice)}</p>
              <BankDetails
                reference={t('donate.bank.reference')}
                payerIs={voice.context === 'parent' ? 'parent' : 'self'}
              />
            </div>
          </SectionCard>
        )}
        <SectionCard
          title={t('donate.history.title', voice)}
          description={
            data.count > 0
              ? t('donate.history.total', { amount: money.eur(data.totalCents) })
              : undefined
          }
          flush
        >
          <DonationHistory history={data.history} />
        </SectionCard>
        <CampaignConsentCard consent={data.campaignConsent} />
      </PageStack>
    </>
  );
}
