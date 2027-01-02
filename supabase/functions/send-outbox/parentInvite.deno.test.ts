import { assert, assertEquals, assertThrows } from '@std/assert';

import type { OutboxClaimRow } from '../../contracts/services.ts';
import { createLogger } from '../_shared/core/log.ts';
import {
  PARENT_INVITE_KEY,
  renderNotificationEmail,
  TemplateError,
} from '../_shared/core/notificationEmail.ts';
import type { EmailMessage } from '../_shared/core/providers/types.ts';
import { runOutbox, type CompleteOptions, type WorkerConfig, type WorkerDeps } from './worker.ts';

/** The row `internal.minor_parent_invite` queues: no user_id, the address from to_email, the link in params. */
const TOKEN = 'ab'.repeat(32);
const params = {
  invitationId: '00000000-0000-4000-8000-000000000099',
  childFirstName: { en: 'Ivan', bg: 'Иван' },
  link: `/invite/${TOKEN}`,
  languages: ['bg', 'en'],
};
const ORIGIN = 'https://app.example.org';

const config: WorkerConfig = {
  appBaseUrl: ORIGIN,
  EMAIL_DAILY_MAX: 90,
  EMAIL_SYSTEM_RESERVE: 40,
  OUTBOX_BATCH: 20,
  EMAIL_PROVIDER: 'sink',
  CODE_HMAC_PEPPER: 'test-pepper',
};

function inviteRow(overrides: Partial<OutboxClaimRow> = {}): OutboxClaimRow {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    user_id: null,
    category: 'account',
    key: PARENT_INVITE_KEY,
    params,
    attempts: 1,
    email: 'parent@example.org',
    language: 'bg',
    ...overrides,
  };
}

const render = (p: unknown, language: 'bg' | 'en' = 'bg') =>
  renderNotificationEmail({
    key: PARENT_INVITE_KEY,
    params: p,
    category: 'account',
    language,
    appBaseUrl: ORIGIN,
  });

Deno.test(
  'the parent invitation carries the invitation link on the app origin, in html and text',
  () => {
    const email = render(params);
    const url = `${ORIGIN}/invite/${TOKEN}`;
    assert(email.html.includes(`href="${url}"`));
    assert(email.text.includes(url));
    // No generic notifications button and no settings link for someone without an account.
    assert(!email.html.includes('/notifications'));
    assert(!email.text.includes('/notifications'));
  },
);

Deno.test('it is Bulgarian first in the formal form, English under it', () => {
  const email = render(params);
  assertEquals(email.subject, 'My DeMolay: Иван ви кани в My DeMolay Bulgaria като родител');
  assert(email.html.includes('Приемете поканата'));
  assert(email.html.includes('Отворете връзката'));
  assert(email.html.includes('Accept the invitation'));
  assert(email.html.includes('Ivan asks you to join'));
  assert(email.text.indexOf('Приемете поканата') < email.text.indexOf('Accept the invitation'));
  // Neither the informal button of the member invitation nor the member wrapper's.
  assert(!email.html.includes('Приеми поканата'));
  assert(!email.html.includes('Отвори My DeMolay'));
});

Deno.test('the row language leads when it is en', () => {
  const email = render(params, 'en');
  assertEquals(email.subject, 'My DeMolay: Ivan asks you to join My DeMolay Bulgaria as a parent');
  assert(email.text.indexOf('Accept the invitation') < email.text.indexOf('Приемете поканата'));
});

Deno.test('without a valid invitation link there is no email', () => {
  const bad = [
    { ...params, link: undefined },
    { ...params, link: 'https://evil.example/invite/' + TOKEN },
    { ...params, link: '//evil.example/invite/' + TOKEN },
    { ...params, link: '/invite/short' },
    { ...params, link: `/invite/${TOKEN}?next=/x` },
  ];
  for (const p of bad) assertThrows(() => render(p), TemplateError);
});

function fakes(max = 90, reserve = 40) {
  const sent: EmailMessage[] = [];
  const completed: { ids: string[]; outcome: string; options: CompleteOptions }[] = [];
  const hits = new Map<string, number>();
  let batches: OutboxClaimRow[][] = [];
  const deps: WorkerDeps = {
    claim: () => Promise.resolve(batches.shift() ?? []),
    claimDigests: () => Promise.resolve([]),
    complete(ids, outcome, options = {}) {
      completed.push({ ids, outcome, options });
      return Promise.resolve();
    },
    counter(kind, subject, limit) {
      const key = `${kind}:${subject}`;
      const current = hits.get(key) ?? 0;
      const allowed = current < limit;
      if (allowed) hits.set(key, current + 1);
      return Promise.resolve({
        allowed,
        hits: current + Number(allowed),
        max: limit,
        resetsAt: '2027-01-03T00:00:00.000Z',
      });
    },
    emailProvider: {
      send(message) {
        sent.push(message);
        return Promise.resolve({ ok: true as const, providerId: 'p1' });
      },
    },
    clock: () => 0,
    pause: () => Promise.resolve(),
    log: createLogger({}, () => {}),
  };
  return {
    deps,
    sent,
    completed,
    hits,
    config: { ...config, EMAIL_DAILY_MAX: max, EMAIL_SYSTEM_RESERVE: reserve },
    setBatches(b: OutboxClaimRow[][]) {
      batches = b;
    },
  };
}

Deno.test(
  'the worker sends the row without a user_id to its address and marks it sent',
  async () => {
    const f = fakes();
    const row = inviteRow();
    f.setBatches([[row]]);
    const result = await runOutbox(f.deps, f.config, { mode: 'immediate' });
    assertEquals([result.claimed, result.sent, result.failed], [1, 1, 0]);
    assertEquals(f.sent[0]!.to, 'parent@example.org');
    assertEquals(f.sent[0]!.idempotencyKey, `outbox:${row.id}`);
    assert(f.sent[0]!.text.includes(`${ORIGIN}/invite/${TOKEN}`));
    assertEquals(f.completed, [{ ids: [row.id], outcome: 'sent', options: { providerId: 'p1' } }]);
    // It takes the outbox lane and the daily total like every other message.
    assertEquals([...f.hits.values()], [1, 1]);
  },
);

Deno.test('the daily budget still applies: at the cap it is released, not sent', async () => {
  const f = fakes(1, 1); // the outbox lane has no room at all
  const row = inviteRow();
  f.setBatches([[row]]);
  const result = await runOutbox(f.deps, f.config, { mode: 'immediate' });
  assertEquals(f.sent, []);
  assert(result.capped);
  assertEquals(f.completed, [
    {
      ids: [row.id],
      outcome: 'release',
      options: { error: 'daily_cap', retryAt: '2027-01-03T00:00:00.000Z' },
    },
  ]);
});

Deno.test('a row whose link was already cleared fails as no_template without a send', async () => {
  const f = fakes();
  const row = inviteRow({ params: { ...params, link: undefined } });
  f.setBatches([[row]]);
  const result = await runOutbox(f.deps, f.config, { mode: 'immediate' });
  assertEquals(result.failed, 1);
  assertEquals(f.sent, []);
  assertEquals(f.completed[0]!.options.error, 'no_template');
  assertEquals(f.hits.size, 0);
});
