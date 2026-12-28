import { zodResolver } from '@hookform/resolvers/zod';
import { VolumeXIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { FormErrorAlert, ResponsiveDialog, SelectField } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useMuteMember } from '@/data/hooks';
import { MUTE_HOURS, MUTE_REASONS, type ID } from '@/domain';
import { useFormatters } from '@/i18n/public';

import { muteFormSchema, type MuteFormValues } from '../chatView';

const EMPTY: MuteFormValues = { hours: '' as never, reason: '' as never };

export interface MuteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversationId: ID;
  userId: ID;
  name: string;
}

/** Mute a member in a group for 1 hour to 30 days, with a reason. Audited; the member is told the end time only. */
export function MuteDialog({ open, onOpenChange, conversationId, userId, name }: MuteDialogProps) {
  const { t } = useTranslation();
  const format = useFormatters();
  const mute = useMuteMember();
  const form = useForm<MuteFormValues>({
    resolver: zodResolver(muteFormSchema),
    defaultValues: EMPTY,
  });

  const close = (next: boolean) => {
    if (!next) form.reset(EMPTY);
    onOpenChange(next);
  };

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await mute.mutateAsync({
        conversationId,
        userId,
        hours: Number(values.hours),
        reason: values.reason,
      });
      toast.success(
        t('chat.mute.done', {
          until: result.mutedUntil ? format.dateTime(result.mutedUntil) : '',
        }),
      );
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
      title={t('chat.mute.title', { name })}
      description={t('chat.mute.description', { name })}
      footer={
        <>
          <Button variant="outline" onClick={() => close(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            form="chat-mute-form"
            variant="destructive"
            disabled={mute.isPending}
          >
            {mute.isPending ? <Spinner aria-hidden="true" /> : <VolumeXIcon aria-hidden="true" />}
            {t('chat.mute.confirm')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id="chat-mute-form"
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <FormErrorAlert message={form.formState.errors.root?.message} />
          <SelectField
            control={form.control}
            name="hours"
            label={t('chat.mute.length')}
            placeholder={t('chat.mute.length')}
            required
            options={MUTE_HOURS.map((hours) => ({
              value: String(hours),
              label: t(`chat.mute.lengths.${hours}`),
            }))}
          />
          <SelectField
            control={form.control}
            name="reason"
            label={t('chat.mute.reason')}
            placeholder={t('chat.mute.reasonPlaceholder')}
            required
            options={MUTE_REASONS.map((reason) => ({
              value: reason,
              label: t(`chat.mute.reasons.${reason}`),
            }))}
          />
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
