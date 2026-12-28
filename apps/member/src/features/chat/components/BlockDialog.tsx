import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common';
import { useBlockUser } from '@/data/hooks';
import type { ID } from '@/domain';

export interface BlockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: ID;
  name: string;
}

/** Block a person: neither can write in the direct conversation; the other person is not told. */
export function BlockDialog({ open, onOpenChange, userId, name }: BlockDialogProps) {
  const { t } = useTranslation();
  const block = useBlockUser();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('chat.block.title', { name })}
      description={t('chat.block.description', { name })}
      confirmLabel={t('chat.block.confirm')}
      variant="destructive"
      onConfirm={async () => {
        await block.mutateAsync(userId);
        toast.success(t('chat.block.done'));
      }}
    />
  );
}
