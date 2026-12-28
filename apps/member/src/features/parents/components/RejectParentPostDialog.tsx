import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';
import { useRejectParentPost } from '@/data/hooks';
import { PARENT_POST_LIMITS } from '@/domain';

/** A moderator rejects a post with a reason of 5 to 300 characters that only the author reads. */
export function RejectParentPostDialog({
  postId,
  onClose,
}: {
  postId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const reject = useRejectParentPost();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setError(null);
    const text = reason.trim();
    if (text.length < PARENT_POST_LIMITS.reasonMin || text.length > PARENT_POST_LIMITS.reasonMax) {
      setError(t('parentsDb.errors.reasonLength'));
      return;
    }
    try {
      await reject.mutateAsync({ id: postId, reason: text });
      toast.success(t('parents.review.rejected'));
      onClose();
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('parents.reject.title')}
      description={t('parents.reject.description')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button variant="destructive" disabled={reject.isPending} onClick={() => void confirm()}>
            {t('parents.reject.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-reason`}>{t('parents.reject.reason')}</Label>
        <Textarea
          id={`${id}-reason`}
          value={reason}
          rows={3}
          maxLength={PARENT_POST_LIMITS.reasonMax}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setReason(event.target.value)}
        />
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
