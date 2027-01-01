import { describe, expect, it } from 'vitest';

import { ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import { DEMO_PERSONAS, type DemoPersonaId, type ID } from '@/domain';

import { signInAs, signInAsCustom } from '../testing';

import { createMockEnquiryRepository } from './enquiryRepository';

const enquiries = createMockEnquiryRepository();
const ids = async () => (await enquiries.list()).items.map((e) => e.id);
const EVERY = [
  'enq-ch1-new',
  'enq-ch2-new',
  'enq-national-new',
  'enq-ch1-under14',
  'enq-ch1-answered',
];
const CH1 = ['enq-ch1-new', 'enq-ch1-under14', 'enq-ch1-answered'];

/** What each demo persona sees: null is refused. The SQL twin is 99_enquiries_access.sql. */
const EXPECTED: Record<DemoPersonaId, ID[] | null> = {
  active_member: null,
  parent: null,
  chapter_secretary: null,
  chapter_chairman: CH1,
  chapter_treasurer: null,
  national_coordinator: null,
  // nat_rep holds nothing here; the system administrator role does
  sysadmin: EVERY,
};

describe('mock enquiryRepository: who may read', () => {
  it.each(DEMO_PERSONAS)('%s', async (persona) => {
    signInAs(persona);
    const expected = EXPECTED[persona];
    if (expected) {
      expect(await ids()).toEqual(expected);
      return;
    }
    await expect(enquiries.list()).rejects.toBeInstanceOf(ForbiddenError);
    await expect(enquiries.get('enq-ch1-new')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(enquiries.setStatus('enq-ch1-new', 'closed')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(enquiries.delete('enq-ch1-new')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each(['exec_director', 'nat_sec'] as const)('%s sees every chapter and none', async (role) => {
    signInAsCustom({ roles: [{ role, scope: { level: 'national' } }] });
    expect(await ids()).toEqual(EVERY);
  });

  it('answers not found outside the scope, as for one that does not exist', async () => {
    signInAs('chapter_chairman');
    for (const id of ['enq-ch2-new', 'enq-national-new', 'enq-missing']) {
      await expect(enquiries.get(id)).rejects.toBeInstanceOf(NotFoundError);
      await expect(enquiries.setStatus(id, 'closed')).rejects.toBeInstanceOf(NotFoundError);
      await expect(enquiries.delete(id)).rejects.toBeInstanceOf(NotFoundError);
    }
  });
});

describe('mock enquiryRepository: the list', () => {
  it('filters by status and chapter, counts the new ones and gives no contacts', async () => {
    signInAs('sysadmin');
    const answered = await enquiries.list({ status: 'answered' });
    expect(answered.items.map((e) => e.id)).toEqual(['enq-ch1-answered']);
    expect(answered.newCount).toBe(4);
    const second = await enquiries.list({ chapterId: 'ch-2' });
    expect(second.items.map((e) => e.id)).toEqual(['enq-ch2-new']);
    expect(second.newCount).toBe(1);
    expect(JSON.stringify(await enquiries.list())).not.toMatch(/@|\+359|meet/);
  });

  it('pages backwards from the last row shown', async () => {
    signInAs('sysadmin');
    const first = await enquiries.list({ limit: 2 });
    expect(first.items).toHaveLength(2);
    const next = await enquiries.list({ limit: 2, before: first.items[1]!.createdAt });
    expect(next.items.map((e) => e.id)).toEqual(EVERY.slice(2, 4));
  });

  it('refuses an unknown status', async () => {
    signInAs('sysadmin');
    await expect(enquiries.list({ status: 'open' as never })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe('mock enquiryRepository: changes', () => {
  it('records who answered, clears it on reopening and audits ids only', async () => {
    const { user } = signInAs('chapter_chairman');
    const answered = await enquiries.setStatus('enq-ch1-new', 'answered');
    expect(answered.answeredBy?.id).toBe(user.id);
    expect(answered.answeredAt).not.toBeNull();
    // the status it already has records nothing
    await enquiries.setStatus('enq-ch1-new', 'answered');
    const closed = await enquiries.setStatus('enq-ch1-new', 'closed');
    expect(closed.answeredAt).toBe(answered.answeredAt);
    const reopened = await enquiries.setStatus('enq-ch1-new', 'new');
    expect(reopened).toMatchObject({ status: 'new', answeredAt: null, answeredBy: null });
    await enquiries.delete('enq-ch1-new');
    expect(db.get('enquiries', 'enq-ch1-new')).toBeUndefined();

    const rows = db.find('auditLog', (a) => a.entityType === 'enquiry');
    expect(rows.map((a) => a.action).sort()).toEqual([
      'enquiry.answered',
      'enquiry.closed',
      'enquiry.deleted',
      'enquiry.reopened',
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/Primerov|@|\+359|meet/);
  });
});
