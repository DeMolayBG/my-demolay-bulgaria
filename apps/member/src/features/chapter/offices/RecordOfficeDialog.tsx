import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { useForm, useFormState, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useSubject } from '@/auth';
import {
  FormErrorAlert,
  SelectField,
  TextField,
  TextareaField,
} from '@/components/common/FormFields';
import { applyServerErrors } from '@/components/common/formErrors';
import { InfoNotice } from '@/components/common/InfoNotice';
import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { UnsavedChangesGuard } from '@/components/common/UnsavedChangesGuard';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import {
  useChapterPeople,
  useCheckRecordOffice,
  useMinutes,
  useMinutesList,
  useRecordOffice,
} from '@/data/hooks';
import type { ID } from '@/domain';
import { termEnd } from '@/domain/offices';
import {
  OFFICE_REASON_MAX,
  recordOfficeFormSchema,
  type RecordOfficeFormValues,
} from '@/domain/schemas/offices';
import type { OfficeCode, OfficeTermView, RecordOfficeInput } from '@/domain/types/offices';
import { toSofiaDateKey } from '@/i18n/format';
import { useFormatters, useLocalized } from '@/i18n/public';
import { clock } from '@/lib/clock';

import {
  approvedMinutes,
  checkLine,
  decisionKindsFor,
  parsePersonKey,
  personKey,
  recordSubjectOf,
  recordableDecisions,
  sameHolder,
} from './officesView';

const FORM_ID = 'record-office-form';
const resolver = zodResolver(recordOfficeFormSchema);
const ROSTER = { page: 1, pageSize: 200 } as const;

export interface RecordOfficeDialogProps {
  /** Null for the National Master Councillor. */
  chapterId: ID | null;
  /** The chapter whose people the sysadmin picks from (the page's chapter). */
  rosterChapterId: ID | null;
  officeCode: OfficeCode;
  /** The open term, when the office is held. */
  current: OfficeTermView | null;
  onClose: () => void;
}

/** Records a holder of one office (`record_office`). Mount it only while it is open. */
export function RecordOfficeDialog({
  chapterId,
  rosterChapterId,
  officeCode,
  current,
  onClose,
}: RecordOfficeDialogProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const format = useFormatters();
  const subject = useSubject();
  const who = recordSubjectOf(subject, chapterId);
  const kinds = decisionKindsFor(who, officeCode);
  const office = t(`offices.names.${officeCode}`);
  const record = useRecordOffice();
  const [defaults] = useState<RecordOfficeFormValues>(() => ({
    person: '',
    startsOn: toSofiaDateKey(clock.now()),
    basis: who.isSysadmin ? 'admin' : 'minutes',
    minutesId: null,
    reason: '',
  }));
  const form = useForm<RecordOfficeFormValues>({ resolver, defaultValues: defaults });
  const { isDirty, errors, isSubmitting } = useFormState({ control: form.control });
  const values = useWatch({ control: form.control }) as RecordOfficeFormValues;
  const basis = values.basis ?? defaults.basis;
  const minutesId = values.minutesId ?? null;

  const list = useMinutesList(chapterId ? { chapterId, status: 'approved' } : null, {
    enabled: basis === 'minutes',
  });
  const minutes = useMinutes(basis === 'minutes' ? minutesId : null);
  const roster = useChapterPeople(rosterChapterId, ROSTER, { enabled: basis === 'admin' });

  const minutesOptions = approvedMinutes(list.data).map((m) => ({
    value: m.id,
    label: t('offices.record.minutesOption', {
      number: m.number,
      year: m.year,
      date: format.date(m.meetingDate),
    }),
  }));
  const decisions = recordableDecisions(
    minutes.data,
    officeCode,
    who.isSysadmin ? ['elected', 'appointed'] : kinds,
  );
  const personOptions =
    basis === 'minutes'
      ? decisions.map((d) => ({
          value: personKey(d.person!),
          label: d.person!.hasAccount
            ? text(d.person!.displayName)
            : t('offices.record.personNoAccount', { name: text(d.person!.displayName) }),
        }))
      : (roster.data?.items ?? []).map((p) => ({
          value: personKey({ personId: p.id, userId: null }),
          label:
            p.claimState === 'claimed'
              ? text(p.displayName)
              : t('offices.record.personNoAccount', { name: text(p.displayName) }),
        }));

  const chosen = values.person ? parsePersonKey(values.person) : null;
  const input: RecordOfficeInput | null = useMemo(
    () =>
      chosen
        ? {
            chapterId,
            officeCode,
            personId: chosen.personId,
            userId: chosen.userId,
            startsOn: values.startsOn ?? defaults.startsOn,
            basis,
            minutesId: basis === 'minutes' ? minutesId : null,
            reason: basis === 'admin' ? (values.reason ?? null) : null,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chapterId, officeCode, values.person, values.startsOn, basis, minutesId, values.reason],
  );
  const check = useCheckRecordOffice(input);
  const line = checkLine(check.data);
  const startsOn = values.startsOn ?? '';
  const validStart = /^\d{4}-\d{2}-\d{2}$/.test(startsOn);

  const submit = form.handleSubmit(async (formValues) => {
    const person = parsePersonKey(formValues.person);
    try {
      await record.mutateAsync({
        chapterId,
        officeCode,
        personId: person.personId,
        userId: person.userId,
        startsOn: formValues.startsOn,
        basis: formValues.basis,
        minutesId: formValues.basis === 'minutes' ? (formValues.minutesId ?? null) : null,
        reason: formValues.basis === 'admin' ? (formValues.reason ?? null) : null,
      });
      toast.success(t('offices.record.success'));
      form.reset(formValues);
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
      size="lg"
      title={t('offices.record.title', { office })}
      description={t('offices.record.description')}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} disabled={isSubmitting}>
            {isSubmitting ? <Spinner aria-hidden="true" /> : null}
            {t('offices.record.submit')}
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
          {current ? (
            <InfoNotice tone="info">
              {chosen && sameHolder(current.holder, chosen)
                ? t('offices.record.reelect', { name: text(current.holder.displayName) })
                : t('offices.record.succeeds', { name: text(current.holder.displayName) })}
            </InfoNotice>
          ) : null}
          {who.isSysadmin ? (
            <SelectField
              control={form.control}
              name="basis"
              label={t('offices.record.basis')}
              required
              options={[
                ...(chapterId
                  ? [{ value: 'minutes', label: t('offices.record.basisMinutes') }]
                  : []),
                { value: 'admin', label: t('offices.record.basisAdmin') },
              ]}
            />
          ) : null}
          {basis === 'minutes' ? (
            <>
              {list.data && minutesOptions.length === 0 ? (
                <InfoNotice tone="warning">{t('offices.record.minutesNone')}</InfoNotice>
              ) : (
                <SelectField
                  control={form.control}
                  name="minutesId"
                  label={t('offices.record.minutes')}
                  required
                  options={minutesOptions}
                />
              )}
              {minutesId && minutes.data && decisions.length === 0 ? (
                <InfoNotice tone="warning">{t('offices.record.noDecision')}</InfoNotice>
              ) : null}
              {minutesId && decisions.length > 0 ? (
                <SelectField
                  control={form.control}
                  name="person"
                  label={t('offices.record.personFromMinutes')}
                  required
                  placeholder={t('offices.record.personPlaceholder')}
                  options={personOptions}
                />
              ) : null}
            </>
          ) : (
            <SelectField
              control={form.control}
              name="person"
              label={t('offices.record.person')}
              required
              placeholder={t('offices.record.personPlaceholder')}
              options={personOptions}
            />
          )}
          <TextField
            control={form.control}
            name="startsOn"
            label={t('offices.record.startsOn')}
            required
            description={
              validStart
                ? t('offices.record.endsOn', { date: format.date(termEnd(startsOn)) })
                : undefined
            }
            inputProps={{ type: 'date' }}
          />
          {basis === 'admin' ? (
            <TextareaField
              control={form.control}
              name="reason"
              label={t('offices.record.reason')}
              description={t('offices.record.reasonHint')}
              required
              rows={3}
              maxLength={OFFICE_REASON_MAX}
            />
          ) : null}
          <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
            {line ? t(line) : ''}
          </p>
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
