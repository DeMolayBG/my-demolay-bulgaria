import { CheckCircle2Icon, CheckIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useAckPost } from '@/data/hooks';
import type { AnnouncementView } from '@/domain';
import { useFormatters } from '@/i18n/public';

/**
 * End of a post that asks for confirmation: "I have read this", then "Confirmed on <date>" (M2j.2).
 * The author is not asked; the status lives in a polite live region so the change is announced.
 */
export function AckButton({ post }: { post: AnnouncementView }) {
  const { t } = useTranslation();
  const { date } = useFormatters();
  const ack = useAckPost();

  return (
    <div
      aria-live="polite"
      className="flex flex-col gap-2 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      {post.ackedAt ? (
        <p className="inline-flex items-center gap-2 font-medium">
          <CheckCircle2Icon aria-hidden="true" className="size-5 text-success" />
          {t('ack.confirmed', { date: date(post.ackedAt) })}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('ack.prompt')}</p>
          <Button
            type="button"
            disabled={ack.isPending}
            onClick={() =>
              ack.mutate(post.id, {
                onSuccess: () => toast.success(t('ack.toast')),
                onError: (caught) => {
                  const { key, params } = errorMessageKey(caught);
                  toast.error(t(key, params));
                },
              })
            }
          >
            {ack.isPending ? <Spinner aria-hidden="true" /> : <CheckIcon aria-hidden="true" />}
            {t('ack.button')}
          </Button>
        </>
      )}
    </div>
  );
}
