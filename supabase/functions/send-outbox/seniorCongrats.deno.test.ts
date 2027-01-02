import { assert, assertEquals, assertThrows } from '@std/assert';

import {
  renderNotificationEmail,
  SENIOR_ADVISOR_LINK,
  SENIOR_CONGRATS_KEY,
  TemplateError,
} from '../_shared/core/notificationEmail.ts';

/** The email the senior job queues (`peopleDb.notifications.seniorCongrats`, in `send-outbox`'s template map). */
const params = {
  firstName: { en: 'Boris', bg: 'Борис' },
  language: 'bg',
  link: '/helpdesk?new=1&subject=advisor',
};

Deno.test('the senior congratulation renders in both languages with the first name in each', () => {
  const bg = renderNotificationEmail({
    key: 'peopleDb.notifications.seniorCongrats',
    params,
    category: 'account',
    language: 'bg',
    appBaseUrl: 'http://localhost:5010',
  });
  const en = renderNotificationEmail({
    key: 'peopleDb.notifications.seniorCongrats',
    params,
    category: 'account',
    language: 'en',
    appBaseUrl: 'http://localhost:5010',
  });
  assert(bg.subject.includes('Борис'));
  assert(en.subject.includes('Boris'));
  assertEquals(bg.subject === en.subject, false);
  // An account notice offers no way to switch it off.
  assert(!en.html.includes('tab=preferences'));
});

const ORIGIN = 'http://localhost:5010';
const renderSenior = (p: unknown, language: 'bg' | 'en' = 'bg') =>
  renderNotificationEmail({
    key: SENIOR_CONGRATS_KEY,
    params: p,
    category: 'account',
    language,
    appBaseUrl: ORIGIN,
  });

Deno.test(
  'the button is the advisor link the text asks the member to open, on the app origin',
  () => {
    for (const language of ['bg', 'en'] as const) {
      const email = renderSenior(params, language);
      const url = `${ORIGIN}${SENIOR_ADVISOR_LINK}`;
      // The HTML escapes the ampersand of the query; the text part keeps it raw.
      assert(email.html.includes(`href="${ORIGIN}/helpdesk?new=1&amp;subject=advisor"`));
      assert(email.text.includes(url));
      // Not the general notifications button.
      assert(!email.html.includes(`href="${ORIGIN}/notifications"`));
      assert(!email.text.includes(`${ORIGIN}/notifications`));
    }
    const bg = renderSenior(params, 'bg');
    assert(bg.html.includes('Кажи ни'));
    assert(bg.html.includes('отвори връзката'));
    assertEquals(bg.html.includes('Към My DeMolay'), false);
    assert(renderSenior(params, 'en').html.includes('Tell us'));
  },
);

Deno.test('the senior congratulation is not sent without the link the senior job writes', () => {
  const bad = [
    { ...params, link: undefined },
    { ...params, link: 'https://evil.example/helpdesk?new=1&subject=advisor' },
    { ...params, link: '//evil.example/helpdesk?new=1&subject=advisor' },
    { ...params, link: '/helpdesk?new=1&subject=advisor&next=//evil.example' },
    { ...params, link: '/invite/' + 'ab'.repeat(32) },
  ];
  for (const p of bad) assertThrows(() => renderSenior(p), TemplateError);
});
