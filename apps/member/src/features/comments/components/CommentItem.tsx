import { EyeIcon, EyeOffIcon, MoreHorizontalIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useSubject } from '@/auth';
import { ConfirmDialog } from '@/components/common';
import { DateTime } from '@/components/common/DateDisplay';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { errorMessageKey } from '@/data/errors';
import { useDeleteComment, useUnhideComment } from '@/data/hooks';
import type { Comment } from '@/domain';
import { useLocalized } from '@/i18n/public';

import { HideCommentDialog } from './HideCommentDialog';

export interface CommentItemProps {
  comment: Comment;
  /** The caller moderates the post (list_comments.canHide). */
  moderator: boolean;
}

/**
 * One comment: author, time and plain text (line breaks kept, links not made clickable). A hidden one
 * shows "Hidden by a moderator" with no text to ordinary readers; its author and the moderators see the
 * text with a marker. A deleted one shows "Deleted".
 */
export function CommentItem({ comment, moderator }: CommentItemProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const subject = useSubject();
  const voice = subject?.memberType === 'parent' ? { context: 'parent' } : {};
  const [hideOpen, setHideOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const remove = useDeleteComment();
  const unhide = useUnhideComment();
  const name = comment.author ? text(comment.author.displayName) : t('comments.item.unknownAuthor');
  const canDelete = comment.mine && !comment.deleted;
  const canModerate = moderator && !comment.deleted;

  const showAgain = async () => {
    try {
      await unhide.mutateAsync(comment.id);
      toast.success(t('comments.item.unhidden'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  let content: React.ReactNode;
  if (comment.deleted) {
    content = <p className="text-sm text-muted-foreground italic">{t('comments.item.deleted')}</p>;
  } else if (comment.hidden && comment.body === null) {
    content = <p className="text-sm text-muted-foreground italic">{t('comments.item.hidden')}</p>;
  } else {
    content = (
      <>
        {comment.hidden ? (
          <p className="text-xs font-medium text-muted-foreground">
            {moderator
              ? t('comments.item.hiddenModerator', {
                  reason: comment.hiddenReason
                    ? t(`comments.hide.reasons.${comment.hiddenReason}`)
                    : '',
                })
              : t('comments.item.hiddenMine', voice)}
          </p>
        ) : null}
        <p
          className={
            comment.hidden
              ? 'text-sm break-words whitespace-pre-wrap text-muted-foreground line-through'
              : 'text-sm break-words whitespace-pre-wrap'
          }
        >
          {comment.body}
        </p>
      </>
    );
  }

  return (
    <article
      aria-label={t('comments.item.by', { name })}
      className="flex gap-3 rounded-lg border bg-card p-3"
    >
      {comment.author ? (
        <UserAvatar
          name={comment.author.displayName}
          seed={comment.author.id}
          size="sm"
          decorative
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          {comment.author ? <span className="font-medium">{name}</span> : null}
          <span className="text-xs text-muted-foreground">
            <DateTime value={comment.createdAt} format="relative" />
          </span>
        </div>
        {content}
      </div>
      {canDelete || canModerate ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label={t('comments.item.actions', { name })}
            >
              <MoreHorizontalIcon aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canDelete ? (
              <DropdownMenuItem onSelect={() => setDeleteOpen(true)}>
                <Trash2Icon aria-hidden="true" />
                {t('comments.item.delete')}
              </DropdownMenuItem>
            ) : null}
            {canModerate && !comment.hidden ? (
              <DropdownMenuItem onSelect={() => setHideOpen(true)}>
                <EyeOffIcon aria-hidden="true" />
                {t('comments.item.hide')}
              </DropdownMenuItem>
            ) : null}
            {canModerate && comment.hidden ? (
              <DropdownMenuItem onSelect={() => void showAgain()}>
                <EyeIcon aria-hidden="true" />
                {t('comments.item.unhide')}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {canModerate ? (
        <HideCommentDialog open={hideOpen} onOpenChange={setHideOpen} commentId={comment.id} />
      ) : null}
      {canDelete ? (
        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title={t('comments.item.deleteTitle', voice)}
          description={t('comments.item.deleteDescription')}
          confirmLabel={t('comments.item.delete')}
          variant="destructive"
          onConfirm={async () => {
            await remove.mutateAsync(comment.id);
            toast.success(t('comments.item.removed'));
          }}
        />
      ) : null}
    </article>
  );
}
