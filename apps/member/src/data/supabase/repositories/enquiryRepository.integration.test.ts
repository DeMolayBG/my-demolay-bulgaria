/// <reference types="node" />
/** M5.7 integration test: the inbox answers each persona as the mock does (99_enquiries.sql rows). */
import { afterAll, describe, expect, it } from 'vitest';

import { ForbiddenError, NotFoundError } from '@/data/errors';
import { idempotent } from '@/data/requestId';
import { adminClient } from '@/test/stack/client';

import { disposeAll, signIn } from '../testing/peopleStack';

afterAll(() => disposeAll());

const seeded = (n: number) => `e9900000-0000-4000-8000-00000000000${n}`;
const CHAPTER_1 = 'c0a00000-0000-4000-8000-000000000001';

/** The seeded rows among those listed: other suites add and remove their own. */
const seededIds = (items: Array<{ id: string }>) =>
  items
    .map((e) => e.id)
    .filter((id) => id.startsWith('e9900000'))
    .sort();

describe('enquiries', () => {
  it("shows the Chairman his chapter's and the system administrator all of them", async () => {
    const chairman = await signIn('u-advisor');
    expect(seededIds((await chairman.enquiries.list()).items)).toEqual([1, 2, 3].map(seeded));
    const admin = await signIn('u-admin');
    expect(seededIds((await admin.enquiries.list()).items)).toEqual([1, 2, 3, 4, 5].map(seeded));
  });

  it.each(['u-member', 'u-parent', 'u-officer', 'u-treasurer', 'u-national-officer'])(
    'refuses %s',
    async (key) => {
      const other = await signIn(key);
      await expect(other.enquiries.list()).rejects.toBeInstanceOf(ForbiddenError);
      await expect(other.enquiries.get(seeded(1))).rejects.toBeInstanceOf(ForbiddenError);
    },
  );

  it('answers not found outside the scope', async () => {
    const chairman = await signIn('u-advisor');
    for (const id of [seeded(4), seeded(5), 'not-an-id']) {
      await expect(chairman.enquiries.get(id)).rejects.toBeInstanceOf(NotFoundError);
    }
  });

  it('answers, reopens and deletes one of its own', async () => {
    const tag = crypto.randomUUID().replaceAll('-', '');
    const email = `${tag}@example.org`;
    const sent = await adminClient().rpc('service_enquiry_submit', {
      p_input: {
        enquirer: 'other',
        chapterId: CHAPTER_1,
        firstName: 'Integration',
        email,
        locale: 'bg',
        privacyAccepted: true,
      },
      p_client_hash: `${tag}${tag}`,
    });
    expect(sent.error).toBeNull();

    const chairman = await signIn('u-advisor');
    let id: string | undefined;
    for (const e of (await chairman.enquiries.list({ status: 'new' })).items) {
      if (e.firstName === 'Integration' && (await chairman.enquiries.get(e.id)).email === email) {
        id = e.id;
      }
    }
    expect(id).toBeDefined();
    const answered = await idempotent(() => chairman.enquiries.setStatus(id!, 'answered'));
    expect(answered.answeredBy).not.toBeNull();
    const reopened = await idempotent(() => chairman.enquiries.setStatus(id!, 'new'));
    expect(reopened).toMatchObject({ status: 'new', answeredAt: null, answeredBy: null });
    await idempotent(() => chairman.enquiries.delete(id!));
    await expect(chairman.enquiries.get(id!)).rejects.toBeInstanceOf(NotFoundError);
  });
});
