import { useTranslation } from 'react-i18next';

import type { ReportedConversation as ReportedConversationData } from '@/domain';
import { MessageBubble } from '@/features/chat/components/MessageBubble';
import { useLocalized } from '@/i18n/public';

/**
 * The result of the audited read: both participants' names and the whole conversation, oldest
 * first, hidden messages marked. No copy or export control.
 */
export function ReportedConversation({ data }: { data: ReportedConversationData }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const messages = [...data.messages].sort((a, b) => a.id - b.id);
  return (
    <div className="flex flex-col gap-3">
      {data.participants.length > 0 ? (
        <p className="text-sm">
          <span className="font-semibold">{t('chatReports.drawer.participants')}: </span>
          {data.participants.map((p) => text(p.displayName)).join(', ')}
        </p>
      ) : null}
      {messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('chat.thread.empty')}</p>
      ) : (
        <ol aria-label={t('chat.thread.messages')} className="flex flex-col gap-2">
          {messages.map((message) => (
            <li key={message.id} className="flex flex-col">
              <MessageBubble message={{ ...message, mine: false }} showSender moderator />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
