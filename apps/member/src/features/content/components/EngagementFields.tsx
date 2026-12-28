import type { UseFormReturn } from 'react-hook-form';
import { useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { SwitchField } from '@/components/common/FormFields';
import { FormControl, FormField, FormItem, FormLabel } from '@/components/ui/form';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useImportantCap } from '@/data/hooks';
import { ACK_REMINDER_DAYS, type AckReminderDays, type AudienceScope, type ID } from '@/domain';

import type { PostFormValues } from '../postForm';

const NONE = 'none';

/**
 * The two engagement switches under the audience (M2j.2): "Important" for those who may publish to
 * the audience, with the weekly cap and what is left of it, and "Ask readers to confirm" with the
 * reminder delay. They are stored by their own call after the post is saved.
 */
export function EngagementFields({
  form,
  scope,
  chapterIds,
  canMarkImportant,
  disabled,
}: {
  form: UseFormReturn<PostFormValues>;
  scope: AudienceScope;
  chapterIds: readonly ID[];
  canMarkImportant: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const ackRequired = useWatch({ control: form.control, name: 'ackRequired' });
  const cap = useImportantCap(scope, chapterIds, canMarkImportant);

  return (
    <div className="flex flex-col gap-4">
      {canMarkImportant ? (
        <SwitchField
          control={form.control}
          name="important"
          label={t('important.composer.importantLabel')}
          description={
            <>
              {t('important.composer.importantDescription')}{' '}
              {cap.data ? (
                <>
                  {t('important.composer.cap', { count: cap.data.cap })}{' '}
                  {cap.data.left !== null
                    ? t('important.composer.left', { count: cap.data.left })
                    : null}
                </>
              ) : null}
            </>
          }
          disabled={disabled}
        />
      ) : null}
      <SwitchField
        control={form.control}
        name="ackRequired"
        label={t('important.composer.ackLabel')}
        description={t('important.composer.ackDescription')}
        disabled={disabled}
      />
      {ackRequired ? (
        <FormField
          control={form.control}
          name="ackReminderDays"
          render={({ field }) => (
            <FormItem className="max-w-sm">
              <FormLabel>{t('important.composer.reminderLabel')}</FormLabel>
              <Select
                value={field.value === null ? NONE : String(field.value)}
                onValueChange={(value) =>
                  field.onChange(value === NONE ? null : (Number(value) as AckReminderDays))
                }
                disabled={disabled}
                name={field.name}
              >
                <FormControl>
                  <SelectTrigger ref={field.ref} onBlur={field.onBlur} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent position="popper">
                  <SelectItem value={NONE}>{t('important.composer.reminderNone')}</SelectItem>
                  {ACK_REMINDER_DAYS.map((days) => (
                    <SelectItem key={days} value={String(days)}>
                      {t('important.composer.reminderDays', { count: days })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          )}
        />
      ) : null}
    </div>
  );
}
