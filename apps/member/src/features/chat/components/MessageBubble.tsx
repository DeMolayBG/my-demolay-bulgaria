import { useTranslation } from 'react-i18next';

import { DateTime } from '@/components/common';
import type { ChatMessage } from '@/domain';
import { useLocalized } from '@/i18n/public';
import { cn } from '@/lib/utils';

import { linkify } from '../chatView';

/** Plain text with http(s) links only; rendered as React text, never as HTML. */
export function LinkifiedText({ text }: { text: string }) {
  return (
    <>
      {linkify(text).map((segment, index) =>
        segment.kind === 'link' ? (
          <a
            key={index}
            href={segment.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="break-all text-primary underline underline-offset-2"
          >
            {segment.text}
          </a>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

export interface MessageBubbleProps {
  message: ChatMessage;
  /** Group threads name the sender on every message. */
  showSender: boolean;
  /** The viewer moderates this group (sees hidden bodies, struck through). */
  moderator?: boolean;
  /** Menu slot (moderation and reporting of a group message). */
  actions?: React.ReactNode;
}

/**
 * One message. A hidden message has no body in the DOM for anyone but its sender and the group's
 * moderators (the server does not send it either).
 */
export function MessageBubble({
  message,
  showSender,
  moderator = false,
  actions,
}: MessageBubbleProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const sender = message.mine
    ? t('chat.you')
    : message.sender
      ? text(message.sender.displayName)
      : message.hidden
        ? null
        : t('chat.formerMember');

  const body = (() => {
    if (!message.hidden) {
      return message.body === null ? null : <LinkifiedText text={message.body} />;
    }
    if (moderator && message.body !== null) {
      return (
        <>
          <span className="text-xs font-semibold">
            {t('chat.thread.hiddenModerator', {
              reason: message.hiddenReason
                ? t(`chat.moderate.reasons.${message.hiddenReason}`)
                : t('chat.thread.hidden'),
            })}
          </span>
          <s className="block">
            <LinkifiedText text={message.body} />
          </s>
        </>
      );
    }
    if (message.mine && message.body !== null) {
      return (
        <>
          <span className="text-xs font-semibold">{t('chat.thread.hiddenOwn')}</span>
          <span className="block opacity-70">
            <LinkifiedText text={message.body} />
          </span>
        </>
      );
    }
    return <em className="text-muted-foreground">{t('chat.thread.hidden')}</em>;
  })();

  return (
    <div
      className={cn(
        'flex max-w-[85%] flex-col gap-1 rounded-lg border px-3 py-2 sm:max-w-[75%]',
        message.mine ? 'self-end bg-secondary/60' : 'self-start bg-card',
        message.hidden && 'border-dashed',
      )}
    >
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-muted-foreground">
        {showSender && sender ? (
          <span className="font-semibold text-foreground">{sender}</span>
        ) : (
          <span className="sr-only">{sender ?? t('chat.thread.hidden')}</span>
        )}
        <DateTime value={message.createdAt} format="time" />
      </span>
      <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{body}</p>
      {actions ? <div className="-mb-1 flex justify-end">{actions}</div> : null}
    </div>
  );
}
