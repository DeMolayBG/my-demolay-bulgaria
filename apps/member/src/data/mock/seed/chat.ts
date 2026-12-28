import type {
  ChatMessageRow,
  ChatUserRow,
  ConversationParticipantRow,
  ConversationRow,
  MessageReportRow,
} from '@/data/store/schema';
import type { ID } from '@/domain';

import { ago, type SeedContext } from './context';

/**
 * Messages (M2h.6), all fictional. One group per chapter and the national group (the SQL derives
 * them from the chapters), a direct conversation between the demo member and his Chairman, one
 * between two members of Sveta Sofia, a hidden group message and one open report so the reports
 * queue has something to show.
 */
export interface ChatSeed {
  conversations: ConversationRow[];
  participants: ConversationParticipantRow[];
  messages: ChatMessageRow[];
  reports: MessageReportRow[];
  chatUsers: ChatUserRow[];
}

export const CHAT_SEED_IDS = {
  national: 'conv-national',
  group: (chapterId: ID) => `conv-group-${chapterId}`,
  memberAdvisor: 'conv-direct-member-advisor',
  members: 'conv-direct-s01-s02',
} as const;

export function seedChat(ctx: SeedContext, chapterIds: ID[]): ChatSeed {
  const created = ago(ctx, { days: 60 });
  const conversations: ConversationRow[] = [
    {
      id: CHAT_SEED_IDS.national,
      kind: 'national_group',
      chapterId: null,
      directKey: null,
      createdBy: null,
      createdAt: created,
      lastMessageAt: null,
    },
    ...chapterIds.map<ConversationRow>((chapterId) => ({
      id: CHAT_SEED_IDS.group(chapterId),
      kind: 'chapter_group',
      chapterId,
      directKey: null,
      createdBy: null,
      createdAt: created,
      lastMessageAt: null,
    })),
    direct(CHAT_SEED_IDS.memberAdvisor, 'u-member', 'u-advisor', created),
    direct(CHAT_SEED_IDS.members, 'u-s01', 'u-s02', created),
  ];

  const lines: Array<[conversationId: ID, sender: ID, hoursAgo: number, body: string]> = [
    [
      CHAT_SEED_IDS.national,
      'u-national-officer',
      96,
      'Регистрацията за Националната конференция е отворена. Ще се видим в Пловдив!',
    ],
    [CHAT_SEED_IDS.national, 'u-s03', 90, 'Супер! Колко души от обител може да дойдат?'],
    [
      CHAT_SEED_IDS.national,
      'u-national-officer',
      88,
      'Без ограничение. Записвай се до края на месеца.',
    ],
    [CHAT_SEED_IDS.group('ch-1'), 'u-advisor', 72, 'Напомняне: събранието в четвъртък е от 18:30.'],
    [CHAT_SEED_IDS.group('ch-1'), 'u-s01', 70, 'Ще донеса знамето.'],
    [CHAT_SEED_IDS.group('ch-1'), 'u-s02', 69, '(placeholder)'],
    [CHAT_SEED_IDS.group('ch-1'), 'u-member', 30, 'Някой има ли бележките от миналия път?'],
    [CHAT_SEED_IDS.group('ch-1'), 'u-officer', 28, 'Качих ги в Ресурси.'],
    [
      CHAT_SEED_IDS.memberAdvisor,
      'u-member',
      34,
      'Здравейте! Мога ли да поема ролята на знаменосец и през пролетта?',
    ],
    [
      CHAT_SEED_IDS.memberAdvisor,
      'u-advisor',
      31,
      'Разбира се. Ще го обявим на следващото събрание.',
    ],
    [CHAT_SEED_IDS.members, 'u-s01', 50, 'Идваш ли на тренировката в събота?'],
    [CHAT_SEED_IDS.members, 'u-s02', 49, 'Да, ще бъда там.'],
  ];
  const messages: ChatMessageRow[] = lines.map(([conversationId, senderId, hours, body], i) => ({
    id: String(i + 1),
    seq: i + 1,
    conversationId,
    senderId,
    body,
    createdAt: ago(ctx, { hours }),
    hiddenAt: null,
    hiddenBy: null,
    hiddenReason: null,
  }));
  const hidden = messages[5]!;
  hidden.body = 'Обидна забележка (пример).';
  hidden.hiddenAt = ago(ctx, { hours: 60 });
  hidden.hiddenBy = 'u-advisor';
  hidden.hiddenReason = 'abuse';

  for (const conversation of conversations) {
    const last = messages.filter((m) => m.conversationId === conversation.id).at(-1);
    conversation.lastMessageAt = last?.createdAt ?? null;
  }

  // Read pointers: the advisor has read the direct thread; the demo member has one unread reply.
  const participants: ConversationParticipantRow[] = [
    pointer(CHAT_SEED_IDS.memberAdvisor, 'u-member', 9),
    pointer(CHAT_SEED_IDS.memberAdvisor, 'u-advisor', 10),
    pointer(CHAT_SEED_IDS.members, 'u-s01', 12),
    pointer(CHAT_SEED_IDS.members, 'u-s02', 12),
    pointer(CHAT_SEED_IDS.group('ch-1'), 'u-member', 7),
  ];

  const reports: MessageReportRow[] = [
    {
      id: 'rep-demo-1',
      conversationId: CHAT_SEED_IDS.group('ch-1'),
      messageId: 6,
      reporterId: 'u-s01',
      reason: 'harassment',
      note: null,
      status: 'open',
      createdAt: ago(ctx, { hours: 66 }),
      closedBy: null,
      closedAt: null,
      outcome: null,
      outcomeNote: null,
    },
  ];

  // The demo parent has not seen the safety notice yet, so the first-use notice shows for them.
  const chatUsers: ChatUserRow[] = [
    'u-member',
    'u-officer',
    'u-advisor',
    'u-treasurer',
    'u-national-officer',
    'u-admin',
    'u-s01',
    'u-s02',
    'u-s03',
  ].map((id) => ({ id, noticeAckAt: ago(ctx, { days: 50 }) }));

  return { conversations, participants, messages, reports, chatUsers };
}

function direct(id: ID, a: ID, b: ID, createdAt: string): ConversationRow {
  return {
    id,
    kind: 'direct',
    chapterId: null,
    directKey: [a, b].sort().join(':'),
    createdBy: a,
    createdAt,
    lastMessageAt: null,
  };
}

function pointer(conversationId: ID, userId: ID, upTo: number): ConversationParticipantRow {
  return { id: `${conversationId}:${userId}`, conversationId, userId, lastReadMessageId: upTo };
}
