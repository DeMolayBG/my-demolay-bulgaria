/**
 * `enquiry-submit` on a running full stack: a visitor of the website sends an enquiry, the chapter's
 * Chairman reads it and is told without a name, another Chairman sees nothing, and the daily job
 * runs through `scheduled`.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import {
  applicant,
  CHAPTER_1,
  fn,
  local,
  persona,
  query,
  resetLimits,
  rest,
  rpc,
  running,
  tokenOf,
} from '../../tools/functions-stack';

const origin = (local.WEB_ORIGINS ?? '').split(',')[0]?.trim() ?? '';
const call = <T = Record<string, unknown>>(body: unknown, from = origin) =>
  fn<T>('enquiry-submit', { headers: { origin: from }, body });

describe.skipIf(!running)('enquiry-submit on a full stack', () => {
  const person = applicant('Enquiry');
  let chairman: string;
  let otherChairman: string;
  let id: string;

  beforeAll(async () => {
    await resetLimits();
    chairman = await tokenOf('u-s12');
    otherChairman = await tokenOf('x-ch2-chairman');
  });

  it('answers the website only', async () => {
    const answer = await call({ action: 'token' }, 'https://evil.example.org');
    expect(answer.status).toBe(403);
  });

  it('takes a form after the fill time and stores it', async () => {
    const issued = await call<{ token: string; under14: boolean }>({ action: 'token' });
    expect(issued.status).toBe(200);
    expect(issued.body.under14).toBe(true);
    const form = {
      action: 'submit',
      token: issued.body.token,
      website: '',
      input: {
        enquirer: 'parent',
        chapterId: CHAPTER_1,
        firstName: person.firstName,
        lastName: person.lastName,
        email: person.email,
        locale: 'en',
        privacyAccepted: true,
      },
    };
    expect((await call(form)).status).toBe(422);
    await new Promise((resolve) => setTimeout(resolve, 5_500));
    const sent = await call(form);
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ received: true });
    const rows = await query<{ id: string }>('select id from public.enquiries where email = $1', [
      person.email,
    ]);
    expect(rows).toHaveLength(1);
    id = rows[0]?.id ?? '';
  });

  it('is read by the Chairman of the chapter and by no other', async () => {
    const detail = await rpc<{ firstName: string }>('enquiry_get', { p_id: id }, chairman);
    expect(detail.firstName).toBe(person.firstName);
    const refused = await rest('enquiry_get', { body: { p_id: id }, token: otherChairman });
    expect(refused.status).toBe(404);
  });

  it('tells the Chairman, without a name or a contact', async () => {
    const rows = await query<{ user_id: string; row: string }>(
      `select n.user_id, row_to_json(n)::text as row from public.notifications n
        where row_to_json(n)::text like '%' || $1 || '%'`,
      [id],
    );
    const told = rows.map((found) => found.user_id);
    expect(told).toContain(persona('u-s12').id);
    expect(told).not.toContain(persona('x-ch2-chairman').id);
    for (const { row } of rows) {
      for (const secret of [person.lastName, person.email]) {
        expect(row).not.toContain(secret);
      }
    }
  });

  it('runs the daily job through `scheduled`', async () => {
    const answer = await fn<{ ok: boolean; summary: Record<string, number> }>('scheduled', {
      headers: { 'x-dm-cron-key': local.CRON_SECRET ?? '' },
      body: { job: 'enquiries-daily' },
    });
    expect(answer.status).toBe(200);
    expect(answer.body.ok).toBe(true);
    expect(answer.body.summary).toEqual({ purged: 0, reminded: 0 });
  });
});
