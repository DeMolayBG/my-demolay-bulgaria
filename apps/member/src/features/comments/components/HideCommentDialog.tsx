import { zodResolver } from '@hookform/resolvers/zod';
import { EyeOffIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { FormErrorAlert, ResponsiveDialog, SelectField } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useHideComment } from '@/data/hooks';
import { HIDE_REASONS, type ID } from '@/domain';

import { hideCommentSchema, type HideCommentValues } from '../commentsView';

const EMPTY: HideCommentValues = { reason: '' as never };

export interface HideCommentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commentId: ID;
}

/** Hide a comment with a reason code (post approvers and system administrators). */
export function HideCommentDialog({ open, onOpenChange, commentId }: HideCommentDialogProps) {
  const { t } = useTranslation();
  const hide = useHideComment();
  const form = useForm<HideCommentValues>({
    resolver: zodResolver(hideCommentSchema),
    defaultValues: EMPTY,
  });
  const formId = `comment-hide-form-${commentId}`;
  const close = (next: boolean) => {
    if (!next) form.reset(EMPTY);
    onOpenChange(next);
  };
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await hide.mutateAsync({ id: commentId, reason: values.reason });
      toast.success(t('comments.hide.hidden'));
      close(false);
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, params) });
    }
  });

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      title={t('comments.hide.title')}
      description={t('comments.hide.description')}
      footer={
        <>
          <Button variant="outline" onClick={() => close(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="destructive" disabled={hide.isPending}>
            {hide.isPending ? <Spinner aria-hidden="true" /> : <EyeOffIcon aria-hidden="true" />}
            {t('comments.item.hide')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id={formId}
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <FormErrorAlert message={form.formState.errors.root?.message} />
          <SelectField
            control={form.control}
            name="reason"
            label={t('comments.hide.reason')}
            placeholder={t('comments.hide.reasonPlaceholder')}
            required
            options={HIDE_REASONS.map((reason) => ({
              value: reason,
              label: t(`comments.hide.reasons.${reason}`),
            }))}
          />
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
