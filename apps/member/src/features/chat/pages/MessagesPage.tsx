import { PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useCan } from '@/auth';
import { EmptyState, PageHeader, PermissionDenied, SegmentedFilter } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useChatState, useConversations } from '@/data/hooks';
import { cn } from '@/lib/utils';

import {
  filterConversations,
  parseChatQuery,
  serializeChatQuery,
  type ChatListView,
  type ChatUrlState,
} from '../chatView';
import { ChatNotice } from '../components/ChatNotice';
import { ConversationList } from '../components/ConversationList';
import { ConversationThread } from '../components/ConversationThread';
import { NewMessageDialog } from '../components/NewMessageDialog';

/**
 * `/messages` (M2h.6): the conversation list and the open thread (`?c=`), side by side on a wide
 * screen and one at a time on a phone, so Back returns from the thread to the list.
 */
export default function MessagesPage() {
  const { t } = useTranslation();
  const allowed = useCan('chat.use');
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => parseChatQuery(params), [params]);
  const chatState = useChatState();
  const list = useConversations();
  const noticeAcked = chatState.data?.noticeAcked ?? false;

  // The first-use notice opens by itself while it was never accepted, until the person chooses.
  const [noticeChoice, setNoticeChoice] = useState<'auto' | 'open' | 'closed'>('auto');
  const noticeOpen =
    noticeChoice === 'open' || (noticeChoice === 'auto' && chatState.data?.noticeAcked === false);
  const setNoticeOpen = (open: boolean) => setNoticeChoice(open ? 'open' : 'closed');

  const hasGroups = list.data?.some((c) => c.kind !== 'direct') ?? false;
  const visible = useMemo(
    () => (list.data ? filterConversations(list.data, state.view) : undefined),
    [list.data, state.view],
  );

  if (!allowed) return <PermissionDenied />;

  const update = (patch: Partial<ChatUrlState>, options?: { replace?: boolean }) =>
    setParams(serializeChatQuery({ ...state, ...patch }), options);
  const openNew = () => (noticeAcked ? update({ newOpen: true }) : setNoticeOpen(true));

  return (
    <>
      <PageHeader
        title={t('nav.messages')}
        description={t('chat.description')}
        actions={
          <Button onClick={openNew}>
            <PlusIcon aria-hidden="true" />
            {t('chat.newMessage')}
          </Button>
        }
      />
      <div className="grid min-h-[60dvh] gap-4 md:grid-cols-[minmax(16rem,22rem)_1fr]">
        <div className={cn('flex min-w-0 flex-col gap-3', state.conversation && 'hidden md:flex')}>
          {hasGroups ? (
            <SegmentedFilter<ChatListView>
              label={t('chat.list.filter')}
              value={state.view}
              onValueChange={(view) => update({ view }, { replace: true })}
              options={[
                { value: 'all', label: t('chat.list.all') },
                { value: 'people', label: t('chat.list.people') },
                { value: 'groups', label: t('chat.list.groups') },
              ]}
            />
          ) : null}
          <ConversationList
            conversations={visible}
            isLoading={list.isPending}
            error={list.error}
            onRetry={() => void list.refetch()}
            activeId={state.conversation}
            onOpen={(conversation) => update({ conversation })}
            filtered={state.view !== 'all'}
            onClearFilter={() => update({ view: 'all' }, { replace: true })}
            onNew={openNew}
          />
        </div>
        <div
          className={cn(
            'flex max-h-[calc(100dvh-10rem)] min-h-[60dvh] min-w-0 flex-col overflow-hidden rounded-lg border bg-background',
            !state.conversation && 'hidden md:flex',
          )}
        >
          {state.conversation ? (
            <ConversationThread
              key={state.conversation}
              conversationId={state.conversation}
              onBack={() => update({ conversation: null })}
              noticeAcked={noticeAcked}
              onOpenNotice={() => setNoticeOpen(true)}
            />
          ) : (
            <EmptyState
              variant="compact"
              title={t('chat.thread.selectTitle')}
              description={t('chat.thread.selectDescription')}
              className="m-auto"
            />
          )}
        </div>
      </div>
      <ChatNotice open={noticeOpen} onOpenChange={setNoticeOpen} />
      <NewMessageDialog
        open={state.newOpen}
        onOpenChange={(open) => update({ newOpen: open }, { replace: !open })}
        onOpened={(conversation) => update({ conversation, newOpen: false })}
      />
    </>
  );
}
