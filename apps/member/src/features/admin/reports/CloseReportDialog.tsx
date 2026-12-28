import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import {
  FormErrorAlert,
  InfoNotice,
  ResponsiveDialog,
  SelectField,
  TextareaField,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useCloseReport } from '@/data/hooks';
import { REPORT_OUTCOMES, type ID } from '@/domain';

import {
  OUTCOME_NOTE_MAX,
  closeReportSchema,
  type CloseReportOutput,
  type CloseReportValues,
} from './reportsView';

const EMPTY: CloseReportValues = { outcome: '' as never, note: '' };

export interface CloseReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportId: ID;
}

/** Close an open report with an outcome and an optional note; the reporter is told without the outcome. */
export function CloseReportDialog({ open, onOpenChange, reportId }: CloseReportDialogProps) {
  const { t } = useTranslation();
  const close = useCloseReport();
  const form = useForm<CloseReportValues, unknown, CloseReportOutput>({
    resolver: zodResolver(closeReportSchema),
    defaultValues: EMPTY,
  });
  const note = useWatch({ control: form.control, name: 'note' }) ?? '';
  const outcome = useWatch({ control: form.control, name: 'outcome' });

  const dismiss = (next: boolean) => {
    if (!next) form.reset(EMPTY);
    onOpenChange(next);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await close.mutateAsync({
        reportId,
        outcome: values.outcome,
        note: values.note ? values.note : undefined,
      });
      toast.success(t('chatReports.close.done'));
      dismiss(false);
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, params) });
    }
  });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={dismiss}
      title={t('chatReports.close.title')}
      description={t('chatReports.close.description')}
      footer={
        <>
          <Button variant="outline" onClick={() => dismiss(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form="close-report-form" disabled={close.isPending}>
            {close.isPending ? <Spinner aria-hidden="true" /> : null}
            {t('chatReports.close.confirm')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id="close-report-form"
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <FormErrorAlert message={form.formState.errors.root?.message} />
          <SelectField
            control={form.control}
            name="outcome"
            label={t('chatReports.close.outcome')}
            placeholder={t('chatReports.close.outcomePlaceholder')}
            required
            options={REPORT_OUTCOMES.map((value) => ({
              value,
              label: t(`chatReports.close.outcomes.${value}`),
            }))}
          />
          {outcome === 'member_suspended' ? (
            <InfoNotice tone="info">{t('chatReports.close.suspendHint')}</InfoNotice>
          ) : null}
          <TextareaField
            control={form.control}
            name="note"
            label={t('chatReports.close.note')}
            description={t('chatReports.close.noteHint', {
              count: note.length,
              max: OUTCOME_NOTE_MAX,
            })}
            rows={3}
          />
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
