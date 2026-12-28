import { zodResolver } from '@hookform/resolvers/zod';
import { EyeIcon, EyeOffIcon, FlagIcon, MoreHorizontalIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { FormErrorAlert, ResponsiveDialog, SelectField } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useHideMessage, useUnhideMessage } from '@/data/hooks';
import { HIDE_REASONS, type ChatMessage } from '@/domain';

import { hideFormSchema, type HideFormValues } from '../chatView';

export interface ModerateMessageMenuProps {
  message: ChatMessage;
  /** Shown in the menu's accessible name. */
  senderName: string;
  moderator: boolean;
  onReport: (messageId: number) => void;
}

/**
 * The menu on a group message: Report for everyone (not on one's own message), and Hide or Show
 * again for the group's moderators. Never rendered in a direct conversation.
 */
export function ModerateMessageMenu({
  message,
  senderName,
  moderator,
  onReport,
}: ModerateMessageMenuProps) {
  const { t } = useTranslation();
  const [hideOpen, setHideOpen] = useState(false);
  const unhide = useUnhideMessage();
  const canReport = !message.mine;
  if (!canReport && !moderator) return null;

  const showAgain = async () => {
    try {
      await unhide.mutateAsync(message.id);
      toast.success(t('chat.moderate.unhidden'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={t('chat.moderate.menu', { name: senderName })}
          >
            <MoreHorizontalIcon aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canReport ? (
            <DropdownMenuItem onSelect={() => onReport(message.id)}>
              <FlagIcon aria-hidden="true" />
              {t('chat.moderate.reportMessage')}
            </DropdownMenuItem>
          ) : null}
          {moderator && !message.hidden ? (
            <DropdownMenuItem onSelect={() => setHideOpen(true)}>
              <EyeOffIcon aria-hidden="true" />
              {t('chat.moderate.hide')}
            </DropdownMenuItem>
          ) : null}
          {moderator && message.hidden ? (
            <DropdownMenuItem onSelect={() => void showAgain()}>
              <EyeIcon aria-hidden="true" />
              {t('chat.moderate.unhide')}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {moderator ? (
        <HideMessageDialog open={hideOpen} onOpenChange={setHideOpen} messageId={message.id} />
      ) : null}
    </>
  );
}

const EMPTY: HideFormValues = { reason: '' as never };

function HideMessageDialog({
  open,
  onOpenChange,
  messageId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  messageId: number;
}) {
  const { t } = useTranslation();
  const hide = useHideMessage();
  const form = useForm<HideFormValues>({
    resolver: zodResolver(hideFormSchema),
    defaultValues: EMPTY,
  });
  const close = (next: boolean) => {
    if (!next) form.reset(EMPTY);
    onOpenChange(next);
  };
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await hide.mutateAsync({ messageId, reason: values.reason });
      toast.success(t('chat.moderate.hidden'));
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
      title={t('chat.moderate.hideTitle')}
      description={t('chat.moderate.hideDescription')}
      footer={
        <>
          <Button variant="outline" onClick={() => close(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            form={`chat-hide-form-${messageId}`}
            variant="destructive"
            disabled={hide.isPending}
          >
            {hide.isPending ? <Spinner aria-hidden="true" /> : <EyeOffIcon aria-hidden="true" />}
            {t('chat.moderate.hide')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id={`chat-hide-form-${messageId}`}
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <FormErrorAlert message={form.formState.errors.root?.message} />
          <SelectField
            control={form.control}
            name="reason"
            label={t('chat.moderate.reason')}
            placeholder={t('chat.moderate.reasonPlaceholder')}
            required
            options={HIDE_REASONS.map((reason) => ({
              value: reason,
              label: t(`chat.moderate.reasons.${reason}`),
            }))}
          />
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
