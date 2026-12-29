import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { SectionCard } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useSetCampaignConsent } from '@/data/hooks';
import type { CampaignConsent } from '@/domain/types/donations';
import { useFormatters } from '@/i18n/public';

import { useDonorVoice } from '../lib/voice';
import { ChoiceCheckbox } from './ChoiceCheckbox';

/**
 * The separate, optional consent to be contacted about fundraising campaigns (owner, 2026-12-29). Never ticked in
 * advance, never tied to the donation, and only for adults and parents: a minor never sees it. While the switch is off
 * the consent is not offered, but a consent already given can always be withdrawn.
 */
export function CampaignConsentCard({ consent }: { consent: CampaignConsent }) {
  const { t } = useTranslation();
  const voice = useDonorVoice();
  const fmt = useFormatters();
  const save = useSetCampaignConsent();
  const [agree, setAgree] = useState(false);

  if (!consent.eligible) return null;
  if (!consent.offered && !consent.granted) return null;

  const run = async (granted: boolean) => {
    try {
      await save.mutateAsync(granted);
      setAgree(false);
      toast.success(t(granted ? 'donate.campaign.given' : 'donate.campaign.withdrawn'));
    } catch (error) {
      const { key, params } = errorMessageKey(error);
      toast.error(t(key, params));
    }
  };

  return (
    <SectionCard title={t('donate.campaign.title')}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t('donate.campaign.body', voice)}</p>
        {consent.granted ? (
          <>
            <p className="text-sm">
              {t('donate.campaign.givenOn', {
                ...voice,
                date: consent.givenAt ? fmt.date(consent.givenAt) : '',
              })}{' '}
              <span className="text-muted-foreground">
                {t('donate.campaign.version', { version: consent.version ?? '' })}
              </span>
            </p>
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={save.isPending}
                onClick={() => void run(false)}
              >
                {t('donate.campaign.withdraw')}
              </Button>
            </div>
          </>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (agree) void run(true);
            }}
          >
            <ChoiceCheckbox
              checked={agree}
              onChange={setAgree}
              label={t('donate.campaign.label')}
              hint={t('donate.campaign.version', { version: consent.currentVersion })}
            />
            <div>
              <Button type="submit" variant="outline" disabled={!agree || save.isPending}>
                {t('donate.campaign.save')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </SectionCard>
  );
}
