import { useTranslation } from 'react-i18next';

import { InstallSteps } from '@/features/intro/components/InstallSteps';
import type { PwaInstallState } from '@/features/shell/pwa/usePwaInstall';

import type { TourCard as TourCardDefinition } from '../tourSets';

/** The body of one card: two short lines. The install card shows the steps for the device. */
export function TourCardBody({
  card,
  pwa,
  formal = false,
}: {
  card: TourCardDefinition;
  /** Parents are addressed with вие in Bulgarian. */
  formal?: boolean;
  pwa: Pick<PwaInstallState, 'platform' | 'iosRoute' | 'canPrompt' | 'promptInstall'>;
}) {
  const { t } = useTranslation();
  if (card.id === 'install') {
    // the same steps as the install guide after the welcome page (features/intro)
    return <InstallSteps pwa={pwa} formal={formal} />;
  }
  return (
    <div className="flex flex-col gap-2">
      <p>{t(`tours.cards.${card.id}.line1`)}</p>
      <p className="text-muted-foreground">{t(`tours.cards.${card.id}.line2`)}</p>
    </div>
  );
}
