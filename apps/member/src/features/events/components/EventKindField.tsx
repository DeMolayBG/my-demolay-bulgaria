import type { Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { EVENT_KINDS } from '@/domain';
import { labelKeys } from '@/i18n/labels';

import type { EventFormValues } from '../eventForm';
import { EventRadioField } from './EventRadioField';

/**
 * The required choice of the kind of event (owner follow-ups 2026-12-28): a public ceremony, a closed work or a
 * rehearsal. It decides who may come: only a public ceremony may welcome guests.
 */
export function EventKindField({ control }: { control: Control<EventFormValues> }) {
  const { t } = useTranslation();
  return (
    <EventRadioField
      control={control}
      name="kind"
      legend={t('events.kindField.legend')}
      description={t('events.kindField.hint')}
      options={EVENT_KINDS.map((kind) => ({
        value: kind,
        label: `${t(labelKeys.eventKind(kind))} — ${t(labelKeys.eventKindHint(kind))}`,
      }))}
    />
  );
}
