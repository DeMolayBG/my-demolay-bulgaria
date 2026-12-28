import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import {
  applyServerErrors,
  FormErrorAlert,
  ResponsiveDialog,
  SwitchField,
  TextareaField,
  TextField,
  UnsavedChangesGuard,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useUpsertFaq } from '@/data/hooks';
import { FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, type FaqItem } from '@/domain';

import { faqEditSchema, type FaqEditOutput, type FaqEditValues } from './faqView';

export interface FaqEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The question to edit (raw answers, with the token), or null to add one. */
  item: FaqItem | null;
}

const valuesOf = (item: FaqItem | null): FaqEditValues => ({
  questionBg: item?.question.bg ?? '',
  questionEn: item?.question.en ?? '',
  answerBg: item?.answer.bg ?? '',
  answerEn: item?.answer.en ?? '',
  published: item?.published ?? true,
});

/** Add or edit a question: the four texts (both languages required), each with a counter, and Published. */
export function FaqEditDialog({ open, onOpenChange, item }: FaqEditDialogProps) {
  const { t } = useTranslation();
  const upsert = useUpsertFaq();
  const form = useForm<FaqEditValues, unknown, FaqEditOutput>({
    resolver: zodResolver(faqEditSchema),
    defaultValues: valuesOf(item),
  });
  const [qbg, qen, abg, aen] = useWatch({
    control: form.control,
    name: ['questionBg', 'questionEn', 'answerBg', 'answerEn'],
  });
  const counter = (value: string | undefined, max: number) =>
    t('faq.dialog.counter', { count: (value ?? '').length, max });

  const close = (next: boolean) => {
    if (!next) form.reset(valuesOf(item));
    onOpenChange(next);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await upsert.mutateAsync({ id: item?.id ?? null, input: values });
      toast.success(t('faq.dialog.saved'));
      onOpenChange(false);
    } catch (caught) {
      if (applyServerErrors(form, caught)) return;
      const { key, params } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, params) });
    }
  });

  return (
    <>
      <UnsavedChangesGuard when={open && form.formState.isDirty} />
      <ResponsiveDialog
        open={open}
        onOpenChange={close}
        size="lg"
        title={item ? t('faq.dialog.editTitle') : t('faq.dialog.createTitle')}
        description={t('faq.dialog.description')}
        footer={
          <>
            <Button variant="outline" onClick={() => close(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button type="submit" form="faq-edit-form" disabled={upsert.isPending}>
              {upsert.isPending ? <Spinner aria-hidden="true" /> : null}
              {t('faq.dialog.save')}
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form
            id="faq-edit-form"
            onSubmit={(event) => void onSubmit(event)}
            noValidate
            className="flex flex-col gap-4"
          >
            <FormErrorAlert message={form.formState.errors.root?.message} />
            <TextField
              control={form.control}
              name="questionBg"
              label={t('faq.dialog.questionBg')}
              description={counter(qbg, FAQ_QUESTION_MAX)}
              required
            />
            <TextareaField
              control={form.control}
              name="answerBg"
              label={t('faq.dialog.answerBg')}
              description={`${counter(abg, FAQ_ANSWER_MAX)} ${t('faq.editor.token')}`}
              required
              rows={4}
            />
            <TextField
              control={form.control}
              name="questionEn"
              label={t('faq.dialog.questionEn')}
              description={counter(qen, FAQ_QUESTION_MAX)}
              required
            />
            <TextareaField
              control={form.control}
              name="answerEn"
              label={t('faq.dialog.answerEn')}
              description={counter(aen, FAQ_ANSWER_MAX)}
              required
              rows={4}
            />
            <SwitchField
              control={form.control}
              name="published"
              label={t('faq.dialog.published')}
              description={t('faq.dialog.publishedHint')}
            />
          </form>
        </Form>
      </ResponsiveDialog>
    </>
  );
}
