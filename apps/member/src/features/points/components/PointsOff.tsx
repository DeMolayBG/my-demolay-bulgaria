import { useTranslation } from 'react-i18next';

import { InfoNotice } from '@/components/common';

/** The feature is switched off (`points_enabled`): every points screen shows this instead. */
export function PointsOff() {
  const { t } = useTranslation();
  return (
    <InfoNotice tone="neutral" title={t('points.off.title')}>
      {t('points.off.body')}
    </InfoNotice>
  );
}
