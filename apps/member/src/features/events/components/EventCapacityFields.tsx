import { useWatch, type Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { SelectField, TextField } from '@/components/common/FormFields';
import { MAX_GUESTS_PER_MEMBER } from '@/domain';
import { LIMITS } from '@/domain/schemas/common';

import type { EventFormValues } from '../eventForm';
import { EventRadioField } from './EventRadioField';

/**
 * "No limit" or a limit of 1 to 10000; in edit mode a hint says how many people are going. Then the
 * guests one member may bring (M2j.4), 0 to 10, shown for a public ceremony only: a closed work or
 * a rehearsal never has guests (owner 2026-12-28).
 */
export function EventCapacityFields({
  control,
  going,
}: {
  control: Control<EventFormValues>;
  /** Number of people going (edit mode), or null for a new event. */
  going: number | null;
}) {
  const { t } = useTranslation();
  const mode = useWatch({ control, name: 'capacityMode' });
  const kind = useWatch({ control, name: 'kind' });
  return (
    <div className="flex flex-col gap-4">
      <EventRadioField
        control={control}
        name="capacityMode"
        legend={t('eventEditor.capacity.legend')}
        options={[
          { value: 'none', label: t('eventEditor.capacity.none') },
          { value: 'limit', label: t('eventEditor.capacity.limit') },
        ]}
      />
      {mode === 'limit' ? (
        <TextField
          control={control}
          name="capacity"
          label={t('eventEditor.capacity.number')}
          description={
            going !== null ? t('eventEditor.capacity.goingHint', { count: going }) : undefined
          }
          required
          inputProps={{ type: 'number', inputMode: 'numeric', min: 1, max: LIMITS.capacity }}
        />
      ) : null}
      {kind === 'public_ceremony' ? (
        <SelectField
          control={control}
          name="guestsAllowed"
          label={t('guests.editor.label')}
          description={t('guests.editor.description')}
          className="max-w-sm"
          options={Array.from({ length: MAX_GUESTS_PER_MEMBER + 1 }, (_, count) => ({
            value: String(count),
            label: count === 0 ? t('guests.editor.none') : t('guests.editor.count', { count }),
          }))}
        />
      ) : null}
    </div>
  );
}
