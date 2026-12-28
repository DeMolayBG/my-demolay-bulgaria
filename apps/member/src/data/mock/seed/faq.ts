import type { FaqItemRow, SettingRow } from '@/data/store/schema';

import { ago, type SeedContext } from './context';

/**
 * The ten launch questions of the help center, word for word as `20260101970210_faq_seed.sql` (the
 * owner's launch texts; no personal data), and a fictional support address.
 */
const ITEMS: Array<[questionBg: string, answerBg: string, questionEn: string, answerEn: string]> = [
  [
    'Как да вляза за първи път?',
    'Отвори връзката от поканата си по имейл. Ако е изтекла, пиши ни от „Помощ“ или на {support_email}.',
    'How do I sign in the first time?',
    'Open the link in your invitation email. If it has expired, write to us from Help or at {support_email}.',
  ],
  [
    'Забравих паролата си.',
    'На екрана за вход натисни „Забравена парола“ и следвай кода, който ще получиш по имейл.',
    'I forgot my password.',
    'On the sign-in screen tap "Forgot password" and use the code we email you.',
  ],
  [
    'Как да остана влязъл?',
    'Отметни „Запомни ме“ при вход. Не го прави на чужд или общ компютър.',
    'How do I stay signed in?',
    'Tick "Remember me" when you sign in. Don\'t on a shared computer.',
  ],
  [
    'Как да добавя приложението на телефона си?',
    'iPhone: Safari → „Сподели“ → „Добави към началния екран“. Android: Chrome → ⋮ → „Инсталирай приложението“.',
    'How do I add the app to my phone?',
    'iPhone: Safari → Share → "Add to Home Screen". Android: Chrome → ⋮ → "Install app".',
  ],
  [
    'Данните ми са грешни.',
    'Поправи ги в „Профил“. Ако не можеш (напр. DeMolay ID или обител), пиши ни от „Помощ“.',
    'My details are wrong.',
    "Fix them in Profile. If you can't (e.g. DeMolay ID or chapter), write to us from Help.",
  ],
  [
    'Колко е членският внос и как се плаща?',
    '8 € на месец, 24 € на тримесечие или 96 € на година, с банков превод и основанието от страница „Членски внос“. Плаща се до месеца, в който навършваш 21 г., включително.',
    'How much are dues and how do I pay?',
    '8 € a month, 24 € a quarter or 96 € a year, by bank transfer with the reference on the Dues page, up to and including the month you turn 21.',
  ],
  [
    'Платих, но не се вижда.',
    'Преводите се отбелязват ръчно от ковчежника до няколко работни дни. Ако след седмица не се вижда, пиши ни.',
    "I paid but it doesn't show.",
    "The Treasurer records transfers by hand within a few working days. If it still doesn't show after a week, write to us.",
  ],
  [
    'Кой вижда данните ми?',
    'Членовете виждат името и обителта ти. Телефонът, адресът и данните на родителите виждат само ръководството и администраторите.',
    'Who sees my details?',
    "Members see your name and chapter. Phone, address and parents' details are seen only by leaders and administrators.",
  ],
  [
    'Как да се свържа с Дьо Моле в чужбина?',
    'В „Дьо Моле по света“ има карта, връзки към юрисдикциите и бутон за контакт с координатора за Европа.',
    'How do I contact DeMolay abroad?',
    '"DeMolay around the world" has a map, links to the jurisdictions and a button to contact the coordinator for Europe.',
  ],
  [
    'Как да изтрия профила си?',
    'Пиши ни от „Помощ“. Записите за плащания се пазят 10 години по закон, без контактните ти данни.',
    'How do I delete my account?',
    'Write to us from Help. Payment records are kept 10 years by law, without your contact details.',
  ],
];

export const FAQ_SEED_SUPPORT_EMAIL = 'support@example.org';

export function seedFaq(ctx: SeedContext): { items: FaqItemRow[]; settings: SettingRow[] } {
  const updatedAt = ago(ctx, { days: 20 });
  return {
    items: ITEMS.map(([questionBg, answerBg, questionEn, answerEn], i) => ({
      id: `faq-${String(i + 1).padStart(2, '0')}`,
      position: i + 1,
      questionBg,
      questionEn,
      answerBg,
      answerEn,
      published: true,
      updatedAt,
      updatedBy: null,
    })),
    settings: [{ id: 'support_email', value: FAQ_SEED_SUPPORT_EMAIL }],
  };
}
