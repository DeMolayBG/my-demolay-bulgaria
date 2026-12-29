import type { ObligatoryDayGuideRow, ObligatoryDayIdeaRow } from '../../store/schema';
import { ago, type SeedContext } from './context';

/**
 * The shipped guidance of the seven obligatory days: the same short, generic text as the seed rows of
 * 20260101985100_obligatory_day_guides.sql (written for the app; it copies no document). No day has a
 * responsible office (20260101985110).
 */
export function seedObligatoryDayGuides(ctx: SeedContext): ObligatoryDayGuideRow[] {
  const at = ctx.now.toISOString();
  const row = (
    id: ObligatoryDayGuideRow['id'],
    window: { bg: string; en: string },
    ideas: { bg: string[]; en: string[] },
  ): ObligatoryDayGuideRow => ({ id, window, ideas, updatedAt: at, updatedBy: null });
  return [
    row(
      'frank_land',
      {
        bg: 'По избор на обителта; съгласувайте датата с националния календар.',
        en: 'The chapter’s choice; agree the date with the national calendar.',
      },
      {
        bg: [
          'Кратка беседа за живота на основателя',
          'Благотворителна кампания с ясна цел',
          'Обща снимка и кратък разказ за деня в новините',
        ],
        en: [
          'A short talk on the founder’s life',
          'A charity drive with a clear goal',
          'A group photo and a short story of the day for the news',
        ],
      },
    ),
    row(
      'comfort',
      { bg: '15 ноември – 31 декември.', en: '15 November – 31 December.' },
      {
        bg: [
          'Посещение в дом за възрастни хора',
          'Картички или малки подаръци, направени от членовете',
          'Помощ за местна организация, която подкрепя хора в нужда',
        ],
        en: [
          'A visit to a care home',
          'Cards or small gifts made by the members',
          'Help for a local group that supports people in need',
        ],
      },
    ),
    row(
      'patriots',
      {
        bg: 'Около национален празник, например 3 март или 6 септември.',
        en: 'Around a national holiday, for example 3 March or 6 September.',
      },
      {
        bg: [
          'Посещение на паметник и полагане на цветя',
          'Беседа за събитие от българската история',
          'Разходка до исторически музей',
        ],
        en: [
          'A visit to a monument, with flowers',
          'A talk on an event from Bulgarian history',
          'A trip to a history museum',
        ],
      },
    ),
    row(
      'devotional',
      {
        bg: 'По избор на обителта, след одобрение от съветниците.',
        en: 'The chapter’s choice, once the advisors have approved the place.',
      },
      {
        bg: [
          'Обща служба в храм, одобрен от съветниците',
          'Кратък разговор след службата за смисъла на деня',
          'Покана към семействата да се присъединят',
        ],
        en: [
          'A service together at a place the advisors approved',
          'A short talk afterwards on what the day means',
          'An invitation for families to join',
        ],
      },
    ),
    row(
      'educational',
      { bg: 'По време на учебната година.', en: 'During the school year.' },
      {
        bg: [
          'Лекция или работилница с гост',
          'Посещение на университет, училище или музей',
          'Членовете представят тема, която са проучили',
        ],
        en: [
          'A talk or workshop with a guest',
          'A visit to a university, school or museum',
          'Members present a topic they have researched',
        ],
      },
    ),
    row(
      'parents',
      {
        bg: 'По избор на обителта; изпратете поканите поне три седмици по-рано.',
        en: 'The chapter’s choice; send the invitations at least three weeks ahead.',
      },
      {
        bg: [
          'Вечеря или чаша чай за родителите',
          'Кратка програма, в която членовете благодарят',
          'Обща разходка или игри за цялото семейство',
        ],
        en: [
          'A dinner or a cup of tea for the parents',
          'A short programme in which the members say thank you',
          'A walk or games for the whole family',
        ],
      },
    ),
    row(
      'government',
      {
        bg: 'В работен ден, по договорка с институцията.',
        en: 'On a working day, as agreed with the institution.',
      },
      {
        bg: [
          'Посещение в общината или в съда',
          'Среща с общински съветник или служител',
          'Кратък разказ в новините за наученото',
        ],
        en: [
          'A visit to the town hall or a court',
          'A meeting with a councillor or an official',
          'A short story in the news about what was learned',
        ],
      },
    ),
  ];
}

/** One fictional idea waiting for an editor, so the queue has something to show (20260101985110). */
export function seedObligatoryDayIdeas(ctx: SeedContext): ObligatoryDayIdeaRow[] {
  return [
    {
      id: 'odi-comfort-1',
      day: 'comfort',
      body: 'Коледни песни в дома за възрастни хора',
      proposedBy: 'u-member',
      status: 'pending',
      reason: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: ago(ctx, { days: 2 }),
    },
  ];
}
