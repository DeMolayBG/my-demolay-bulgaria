import { useTranslation } from 'react-i18next';

import type { ConversationSummary } from '@/domain';
import { useLocalized } from '@/i18n/public';

/** The title of a conversation: the other person, the chapter group or the national group. */
export function useConversationTitle() {
  const { t } = useTranslation();
  const { text } = useLocalized();
  return (conversation: ConversationSummary): string => {
    if (conversation.kind === 'national_group') return t('chat.nationalGroup');
    if (conversation.kind === 'chapter_group') {
      return t('chat.chapterGroup', {
        name: conversation.chapterName ? text(conversation.chapterName) : '',
      });
    }
    return conversation.other ? text(conversation.other.displayName) : t('chat.formerMember');
  };
}
