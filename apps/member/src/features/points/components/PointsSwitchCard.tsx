import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useCan } from '@/auth';
import { Section } from '@/components/common';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { usePointsStatus, useSetPointsEnabled } from '@/data/hooks';
import { errorMessageKey } from '@/data/errors';

/**
 * The system administrator's switch for the brothers' points (M2k.4, owner answer 1): off until the privacy notice
 * describes open scoring. Turning it on scores only what happens from then on. Audited as `setting.changed`.
 */
export function PointsSwitchCard() {
  const { t } = useTranslation();
  const id = useId();
  const allowed = useCan('points.admin');
  const status = usePointsStatus(allowed);
  const set = useSetPointsEnabled();
  if (!allowed || !status.data) return null;
  return (
    <Section
      title={t('points.admin.title')}
      description={t('points.admin.description')}
      headingLevel={2}
    >
      <div className="flex items-center gap-3">
        <Switch
          id={id}
          checked={status.data.enabled}
          disabled={set.isPending}
          onCheckedChange={(on) =>
            set.mutate(on, {
              onSuccess: () =>
                toast.success(on ? t('points.admin.turnedOn') : t('points.admin.turnedOff')),
              onError: (error) => {
                const { key, params } = errorMessageKey(error);
                toast.error(t(key, params));
              },
            })
          }
        />
        <Label htmlFor={id}>{t('points.admin.switch')}</Label>
      </div>
    </Section>
  );
}
