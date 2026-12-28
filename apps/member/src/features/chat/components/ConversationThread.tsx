import { ArrowDownIcon, ArrowLeftIcon, BanIcon, FlagIcon, UsersIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { DateTime, ErrorState, InfoNotice, ListSkeleton, NotFoundState } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorMessageKey, isNotFound } from '@/data/errors';
import {
  useConversation,
  useOlderMessages,
  useSendChatMessage,
  useUnblockUser,
} from '@/data/hooks';
import type { ChatMessage, ID } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

import { dayKey, mergeMessages } from '../chatView';
import { useConversationTitle } from '../useConversationTitle';
import { BlockDialog } from './BlockDialog';
import { Composer } from './Composer';
import { GroupInfoDrawer } from './GroupInfoDrawer';
import { MessageBubble } from './MessageBubble';
import { ModerateMessageMenu } from './ModerateMessageMenu';
import { ReportDialog } from './ReportDialog';

export interface ConversationThreadProps {
  conversationId: ID;
  onBack: () => void;
  noticeAcked: boolean;
  onOpenNotice: () => void;
}

const NEAR_BOTTOM_PX = 80;

/**
 * One conversation: the messages oldest to newest with day separators, the Report button in the
 * header of every thread, Block for a direct conversation, "Who is here" for a group, and the
 * composer. New messages arrive by polling and are announced politely without moving focus; a
 * reader scrolled up is offered "New messages" instead of being moved.
 */
export function ConversationThread({
  conversationId,
  onBack,
  noticeAcked,
  onOpenNotice,
}: ConversationThreadProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const format = useFormatters();
  const titleOf = useConversationTitle();
  const query = useConversation(conversationId);
  const send = useSendChatMessage();
  const unblock = useUnblockUser();
  const olderQuery = useOlderMessages();
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [showJump, setShowJump] = useState(false);
  const [reportFor, setReportFor] = useState<{ messageId?: number } | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const newest = useRef<number | null>(null);

  const page = query.data;
  const messages = useMemo(
    () => mergeMessages(older, page?.messages ?? []),
    [older, page?.messages],
  );
  const rows = useMemo(
    () =>
      messages.map((message, index) => ({
        message,
        separator:
          index === 0 || dayKey(message.createdAt) !== dayKey(messages[index - 1]!.createdAt),
      })),
    [messages],
  );
  const hasMore = olderHasMore ?? page?.hasMore ?? false;

  const nearBottom = () => {
    const el = scroller.current;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
  };
  const toBottom = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
    setShowJump(false);
  };

  useEffect(() => {
    const last = page?.messages[0]?.id ?? null;
    if (last === null) return;
    const previous = newest.current;
    newest.current = last;
    if (previous === null) {
      toBottom();
      return;
    }
    if (last <= previous) return;
    const fresh = (page?.messages ?? []).filter((m) => m.id > previous && !m.mine).length;
    if (fresh > 0) setAnnouncement(t('chat.thread.announce', { count: fresh }));
    if (nearBottom()) toBottom();
    else if (fresh > 0) setShowJump(true);
  }, [page?.messages, t]);

  if (query.isPending) return <ListSkeleton rows={6} label={t('chat.thread.messages')} />;
  if (query.error) {
    return isNotFound(query.error) ? (
      <NotFoundState
        title={t('chat.thread.notFoundTitle')}
        description={t('chat.thread.notFoundDescription')}
        actions={
          <Button variant="outline" onClick={onBack}>
            {t('chat.thread.back')}
          </Button>
        }
      />
    ) : (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  const conversation = page!.conversation;
  const direct = conversation.kind === 'direct';
  const title = titleOf(conversation);
  const other = conversation.other;
  const moderator = page!.canModerate;

  const loadOlder = async () => {
    const oldest = messages[0]?.id;
    if (oldest === undefined) return;
    try {
      const result = await olderQuery.mutateAsync({ conversationId, before: oldest });
      setOlder((current) => mergeMessages(current, result.messages));
      setOlderHasMore(result.hasMore);
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  const doUnblock = async () => {
    if (!other) return;
    try {
      await unblock.mutateAsync(other.id);
      toast.success(t('chat.block.unblocked'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  const disabledReason: React.ReactNode | null = !noticeAcked ? (
    <span className="flex flex-wrap items-center gap-2">
      {t('chat.composer.needsNotice')}
      <Button variant="link" className="h-auto min-h-11 p-0" onClick={onOpenNotice}>
        {t('chat.composer.openNotice')}
      </Button>
    </span>
  ) : page!.blockedByMe ? (
    t('chat.thread.blockedByMe')
  ) : page!.mutedUntil ? (
    t('chat.thread.mutedUntil', { until: format.dateTime(page!.mutedUntil) })
  ) : null;

  return (
    <section aria-labelledby="chat-thread-title" className="flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b p-3">
        <Button
          variant="ghost"
          size="icon"
          className="size-11 md:hidden"
          onClick={onBack}
          aria-label={t('chat.thread.back')}
        >
          <ArrowLeftIcon aria-hidden="true" />
        </Button>
        <h2 id="chat-thread-title" className="min-w-0 flex-1 truncate text-base font-semibold">
          {title}
        </h2>
        {!direct ? (
          <Button variant="outline" className="min-h-11" onClick={() => setMembersOpen(true)}>
            <UsersIcon aria-hidden="true" />
            {t('chat.thread.whoIsHere')}
          </Button>
        ) : null}
        {direct && other && !page!.blockedByMe ? (
          <Button variant="outline" className="min-h-11" onClick={() => setBlockOpen(true)}>
            <BanIcon aria-hidden="true" />
            {t('chat.thread.block')}
          </Button>
        ) : null}
        {page!.canReport ? (
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => setReportFor({})}
            aria-label={
              direct ? t('chat.thread.reportPerson', { name: title }) : t('chat.thread.reportGroup')
            }
          >
            <FlagIcon aria-hidden="true" />
            {t('chat.thread.report')}
          </Button>
        ) : null}
      </header>

      <div className="flex flex-col gap-2 px-3 pt-2">
        {page!.reportedByMe ? (
          <InfoNotice
            tone="success"
            role="status"
            action={
              direct && other && !page!.blockedByMe ? (
                <Button variant="outline" className="min-h-11" onClick={() => setBlockOpen(true)}>
                  <BanIcon aria-hidden="true" />
                  {t('chat.thread.block')}
                </Button>
              ) : undefined
            }
          >
            {t('chat.thread.reported')}
          </InfoNotice>
        ) : null}
        {page!.blockedByMe ? (
          <InfoNotice
            tone="neutral"
            action={
              <Button variant="outline" className="min-h-11" onClick={() => void doUnblock()}>
                {t('chat.thread.unblock')}
              </Button>
            }
          >
            {t('chat.thread.blockedByMe')}
          </InfoNotice>
        ) : null}
        {page!.mutedUntil ? (
          <InfoNotice tone="warning">
            {t('chat.thread.mutedUntil', { until: format.dateTime(page!.mutedUntil) })}
          </InfoNotice>
        ) : null}
      </div>

      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {hasMore ? (
          <div className="flex justify-center pb-2">
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => void loadOlder()}
              disabled={olderQuery.isPending}
            >
              {t('chat.thread.loadOlder')}
            </Button>
          </div>
        ) : null}
        {messages.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('chat.thread.empty')}</p>
        ) : (
          <ol aria-label={t('chat.thread.messages')} className="flex flex-col gap-2">
            {rows.map(({ message, separator }) => {
              const senderName = message.mine
                ? t('chat.you')
                : message.sender
                  ? text(message.sender.displayName)
                  : t('chat.formerMember');
              return (
                <li key={message.id} className="flex flex-col gap-2">
                  {separator ? (
                    <span className="self-center rounded-full bg-muted px-3 py-0.5 text-xs text-muted-foreground">
                      <DateTime value={message.createdAt} format="dateLong" />
                    </span>
                  ) : null}
                  <MessageBubble
                    message={message}
                    showSender={!direct}
                    moderator={moderator}
                    actions={
                      direct ? undefined : (
                        <ModerateMessageMenu
                          message={message}
                          senderName={senderName}
                          moderator={moderator}
                          onReport={(messageId) => setReportFor({ messageId })}
                        />
                      )
                    }
                  />
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {showJump ? (
        <div className="flex justify-center py-1">
          <Button variant="secondary" className="min-h-11" onClick={toBottom}>
            <ArrowDownIcon aria-hidden="true" />
            {t('chat.thread.newMessages')}
          </Button>
        </div>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <Composer
        disabledReason={disabledReason}
        pending={send.isPending}
        onSend={(body) => send.mutateAsync({ conversationId, body })}
      />

      {reportFor ? (
        <ReportDialog
          open
          onOpenChange={(next) => {
            if (!next) setReportFor(null);
          }}
          conversationId={conversationId}
          messageId={reportFor.messageId}
        />
      ) : null}
      {direct && other ? (
        <BlockDialog open={blockOpen} onOpenChange={setBlockOpen} userId={other.id} name={title} />
      ) : null}
      {!direct ? (
        <GroupInfoDrawer
          open={membersOpen}
          onOpenChange={setMembersOpen}
          conversationId={conversationId}
          title={title}
          moderator={moderator}
        />
      ) : null}
    </section>
  );
}
