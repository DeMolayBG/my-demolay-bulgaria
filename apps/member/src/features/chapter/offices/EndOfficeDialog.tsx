import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useFormState, useWatch } from 'react-hook-form';
import type { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useSubject } from '@/auth';
import { FormErrorAlert, SelectField, TextareaField } from '@/components/common/FormFields';
import { applyServerErrors } from '@/components/common/formErrors';
import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { UnsavedChangesGuard } from '@/components/common/UnsavedChangesGuard';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useEndOffice, useMinutesList } from '@/data/hooks';
import { officeDefinition } from '@/domain/offices';
import { OFFICE_REASON_MAX, endOfficeSchema } from '@/domain/schemas/offices';
import { OFFICE_END_REASONS, type OfficeTermView } from '@/domain/types/offices';
import { useFormatters, useLocalized } from '@/i18n/public';

import { approvedMinutes, recordSubjectOf } from './officesView';

const FORM_ID = 'end-office-form';
const resolver = zodResolver(endOfficeSchema);
type EndValues = z.input<typeof endOfficeSchema>;

/** Ends an open term (`end_office`). Mount it only while it is open. */
export function EndOfficeDialog({ term, onClose }: { term: OfficeTermView; onClose: () => void }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const format = useFormatters();
  const subject = useSubject();
  const who = recordSubjectOf(subject, term.chapterId);
  const office = t(`offices.names.${term.officeCode}`);
  // The Scribe ends an elected office only from minutes recording the resignation or vacancy.
  const office0 = officeDefinition(term.officeCode);
  const needsMinutes =
    !who.isSysadmin &&
    office0.elected &&
    !who.capacities.some((c) => c !== 'scribe_from_minutes' && office0.recordedBy.includes(c));
  const end = useEndOffice();
  const [defaults] = useState<EndValues>(() => ({
    reason: 'resigned',
    note: '',
    minutesId: null,
  }));
  const form = useForm<EndValues>({ resolver, defaultValues: defaults });
  const { isDirty, errors, isSubmitting } = useFormState({ control: form.control });
  const reason = useWatch({ control: form.control, name: 'reason' });
  const list = useMinutesList(
    needsMinutes && term.chapterId ? { chapterId: term.chapterId, status: 'approved' } : null,
  );

  const submit = form.handleSubmit(async (values) => {
    try {
      await end.mutateAsync({
        termId: term.id,
        input: {
          reason: values.reason,
          note: values.note || null,
          minutesId: needsMinutes ? (values.minutesId ?? null) : null,
        },
      });
      toast.success(t('offices.end.success'));
      form.reset(values);
      onClose();
    } catch (caught) {
      if (applyServerErrors(form, caught)) return;
      const { key, params } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, params) });
    }
  });

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('offices.end.title', { office })}
      description={t('offices.end.description', { name: text(term.holder.displayName) })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} variant="destructive" disabled={isSubmitting}>
            {isSubmitting ? <Spinner aria-hidden="true" /> : null}
            {t('offices.end.submit')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id={FORM_ID}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-4"
        >
          <UnsavedChangesGuard when={isDirty && !isSubmitting} />
          <FormErrorAlert message={errors.root?.message} />
          <SelectField
            control={form.control}
            name="reason"
            label={t('offices.end.reason')}
            required
            options={OFFICE_END_REASONS.map((value) => ({
              value,
              label: t(`offices.end.reasons.${value}`),
            }))}
          />
          {needsMinutes ? (
            <SelectField
              control={form.control}
              name="minutesId"
              label={t('offices.end.minutes')}
              required
              options={approvedMinutes(list.data).map((m) => ({
                value: m.id,
                label: t('offices.record.minutesOption', {
                  number: m.number,
                  year: m.year,
                  date: format.date(m.meetingDate),
                }),
              }))}
            />
          ) : null}
          <TextareaField
            control={form.control}
            name="note"
            label={t('offices.end.note')}
            description={t('offices.end.noteHint')}
            required={reason === 'other'}
            optional={reason !== 'other'}
            rows={3}
            maxLength={OFFICE_REASON_MAX}
          />
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
