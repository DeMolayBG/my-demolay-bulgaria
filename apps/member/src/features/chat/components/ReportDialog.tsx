import { zodResolver } from '@hookform/resolvers/zod';
import { FlagIcon } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import {
  applyServerErrors,
  FormErrorAlert,
  ResponsiveDialog,
  SelectField,
  TextareaField,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useReportConversation } from '@/data/hooks';
import { REPORT_REASONS, type ID } from '@/domain';

import {
  REPORT_NOTE_MAX,
  reportFormSchema,
  type ReportFormOutput,
  type ReportFormValues,
} from '../chatView';

const EMPTY: ReportFormValues = { reason: '' as never, note: '' };

export interface ReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: ID;
  /** Set when one group message is reported. */
  messageId?: number;
  onReported?: () => void;
}

/**
 * Report a conversation (or one group message): a reason, an optional note that must not repeat
 * the message, and a plain statement of what happens next.
 */
export function ReportDialog({
  open,
  onOpenChange,
  conversationId,
  messageId,
  onReported,
}: ReportDialogProps) {
  const { t } = useTranslation();
  const report = useReportConversation();
  const form = useForm<ReportFormValues, unknown, ReportFormOutput>({
    resolver: zodResolver(reportFormSchema),
    defaultValues: EMPTY,
  });
  const note = useWatch({ control: form.control, name: 'note' }) ?? '';

  const close = (next: boolean) => {
    if (!next) form.reset(EMPTY);
    onOpenChange(next);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await report.mutateAsync({
        conversationId,
        reason: values.reason,
        note: values.note ? values.note : undefined,
        messageId,
      });
      toast.success(t('chat.report.done'));
      close(false);
      onReported?.();
    } catch (caught) {
      if (applyServerErrors(form, caught)) return;
      const { key, params } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, params) });
    }
  });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      title={messageId ? t('chat.report.titleMessage') : t('chat.report.title')}
      description={t('chat.report.description')}
      footer={
        <>
          <Button variant="outline" onClick={() => close(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            form="chat-report-form"
            variant="destructive"
            disabled={report.isPending}
          >
            {report.isPending ? <Spinner aria-hidden="true" /> : <FlagIcon aria-hidden="true" />}
            {t('chat.report.submit')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id="chat-report-form"
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <FormErrorAlert message={form.formState.errors.root?.message} />
          <SelectField
            control={form.control}
            name="reason"
            label={t('chat.report.reason')}
            placeholder={t('chat.report.reasonPlaceholder')}
            required
            options={REPORT_REASONS.map((reason) => ({
              value: reason,
              label: t(`chat.report.reasons.${reason}`),
            }))}
          />
          <TextareaField
            control={form.control}
            name="note"
            label={t('chat.report.note')}
            description={t('chat.report.noteHint', { count: note.length, max: REPORT_NOTE_MAX })}
            rows={3}
          />
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
