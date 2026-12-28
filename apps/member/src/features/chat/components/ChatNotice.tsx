import { ShieldCheckIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ResponsiveDialog } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useAckChatNotice } from '@/data/hooks';

export interface ChatNoticeProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The first-use safeguarding notice. "I understand" records the acceptance (needed before starting
 * a conversation or sending); "Not now" closes it and the composer stays disabled.
 */
export function ChatNotice({ open, onOpenChange }: ChatNoticeProps) {
  const { t } = useTranslation();
  const ack = useAckChatNotice();

  const accept = async () => {
    try {
      await ack.mutateAsync();
      onOpenChange(false);
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('chat.notice.title')}
      description={t('chat.notice.private')}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('chat.notice.later')}
          </Button>
          <Button onClick={() => void accept()} disabled={ack.isPending}>
            {ack.isPending ? (
              <Spinner aria-hidden="true" />
            ) : (
              <ShieldCheckIcon aria-hidden="true" />
            )}
            {t('chat.notice.accept')}
          </Button>
        </>
      }
    >
      <ul className="flex list-disc flex-col gap-2 ps-5 text-sm leading-relaxed">
        <li>{t('chat.notice.report')}</li>
        <li>{t('chat.notice.parents')}</li>
        <li>{t('chat.notice.retention')}</li>
        <li>{t('chat.notice.kind')}</li>
      </ul>
    </ResponsiveDialog>
  );
}
