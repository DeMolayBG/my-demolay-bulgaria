import { MessagesSquareIcon, UsersIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { DateTime, EmptyState, ErrorState, ListSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import type { ConversationSummary, ID } from '@/domain';
import { cn } from '@/lib/utils';

import { useConversationTitle } from '../useConversationTitle';

export interface ConversationListProps {
  conversations: ConversationSummary[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  activeId: ID | null;
  onOpen: (id: ID) => void;
  /** True when a list filter hides some conversations. */
  filtered: boolean;
  onClearFilter: () => void;
  onNew?: () => void;
}

/**
 * The person's conversations, newest activity first: a name, a one-line preview (never of a hidden
 * message), the time and an unread count in text (not colour alone).
 */
export function ConversationList({
  conversations,
  isLoading,
  error,
  onRetry,
  activeId,
  onOpen,
  filtered,
  onClearFilter,
  onNew,
}: ConversationListProps) {
  const { t } = useTranslation();
  const title = useConversationTitle();

  if (isLoading) return <ListSkeleton rows={5} label={t('chat.list.label')} />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!conversations || conversations.length === 0) {
    return filtered ? (
      <EmptyState
        variant="compact"
        title={t('chat.list.emptyFilterTitle')}
        description={t('chat.list.emptyFilterDescription')}
        action={
          <Button variant="outline" onClick={onClearFilter}>
            {t('chat.list.all')}
          </Button>
        }
      />
    ) : (
      <EmptyState
        variant="compact"
        icon={MessagesSquareIcon}
        title={t('chat.list.emptyTitle')}
        description={t('chat.list.emptyDescription')}
        action={onNew ? <Button onClick={onNew}>{t('chat.newMessage')}</Button> : undefined}
      />
    );
  }

  return (
    <ul aria-label={t('chat.list.label')} className="flex flex-col gap-1">
      {conversations.map((conversation) => {
        const name = title(conversation);
        const active = conversation.id === activeId;
        return (
          <li key={conversation.id}>
            <button
              type="button"
              onClick={() => onOpen(conversation.id)}
              aria-current={active ? 'true' : undefined}
              className={cn(
                'flex min-h-11 w-full items-start gap-3 rounded-lg border px-3 py-2 text-start',
                'hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                active ? 'border-primary bg-accent' : 'bg-card',
              )}
            >
              {conversation.kind === 'direct' ? (
                <MessagesSquareIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              ) : (
                <UsersIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-baseline justify-between gap-2">
                  <span
                    className={cn('truncate text-sm', conversation.unread > 0 && 'font-semibold')}
                  >
                    {name}
                  </span>
                  {conversation.lastMessageAt ? (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      <DateTime value={conversation.lastMessageAt} format="relative" />
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted-foreground">
                    {conversation.preview ?? t('chat.list.noMessages')}
                  </span>
                  {conversation.unread > 0 ? (
                    <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
                      {t('chat.list.unread', { count: conversation.unread })}
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
