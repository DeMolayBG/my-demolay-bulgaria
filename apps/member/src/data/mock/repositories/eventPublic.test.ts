import { describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import { DEMO_PERSONAS, type DemoPersonaId, type Event } from '@/domain';

import { DEMO_USER_IDS } from '../seed/demoAccounts';
import { signInAs } from '../testing';
import { createMockEventRepository } from './eventRepository';

/** The twin of supabase/tests/database/99_events_public_signoff.sql. */

const EVENT = 'ev-ch1-installation';
const CITY = { en: 'Sofia', bg: 'София' };
const events = createMockEventRepository();

/** Who holds `event.approve` for an event of chapter 1 (ROLES-AND-PERMISSIONS §4). */
const APPROVERS: readonly DemoPersonaId[] = [
  'chapter_chairman',
  'national_coordinator',
  'sysadmin',
];

const edit = (patch: Partial<Event>) => db.update('events', EVENT, (e) => ({ ...e, ...patch }));

function setBirthDate(persona: DemoPersonaId, birthDate: string | null) {
  db.update('members', DEMO_USER_IDS[persona], (m) => ({
    ...m,
    private: { ...m.private, birthDate },
  }));
}

const audits = () =>
  db
    .find('auditLog', (a) => a.entityId === EVENT && a.action.startsWith('event.public_'))
    .map((a) => a.action.replace('event.public_', ''));

describe('mock public sign-off of an event', () => {
  it.each(DEMO_PERSONAS)('lets %s change it only with event.approve', async (persona) => {
    signInAs(persona);
    const may = APPROVERS.includes(persona);
    const state = await events.publicSiteState(EVENT).catch((error: unknown) => error);
    if (state instanceof Error) {
      // an account that cannot read the event at all
      expect(may).toBe(false);
      await expect(events.setPublicSite(EVENT, true, CITY)).rejects.toThrow();
      return;
    }
    expect((state as { canChange: boolean }).canChange).toBe(may);
    if (may) {
      expect((await events.setPublicSite(EVENT, true, CITY)).isPublic).toBe(true);
    } else {
      await expect(events.setPublicSite(EVENT, true, CITY)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(events.setPublicSite(EVENT, false)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('answers not found for an unknown event', async () => {
    signInAs('chapter_chairman');
    await expect(events.publicSiteState('nope')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('offers the chapter city, stores the city and audits a change once', async () => {
    signInAs('chapter_chairman');
    expect(await events.publicSiteState(EVENT)).toMatchObject({
      isPublic: false,
      city: { en: '', bg: '' },
      chapterCity: CITY,
      blockers: [],
    });
    const state = await events.setPublicSite(EVENT, true, { en: ' Sofia ', bg: 'София' });
    expect(state).toMatchObject({ isPublic: true, city: CITY });
    expect(state.approvedBy?.id).toBe(DEMO_USER_IDS.chapter_chairman);
    await events.setPublicSite(EVENT, true, CITY);
    await events.setPublicSite(EVENT, false);
    await events.setPublicSite(EVENT, false);
    expect(audits()).toEqual(['approved', 'withdrawn']);
    expect((await events.publicSiteState(EVENT)).removedByEdit).toBe(false);

    signInAs('active_member');
    await expect(events.publicSiteState(EVENT)).resolves.toMatchObject({
      canChange: false,
      approvedBy: null,
      blockers: [],
      removedByEdit: false,
    });
  });

  it.each([
    ['a draft', { status: 'draft' }, 'notPublished'],
    ['a cancelled event', { status: 'cancelled' }, 'notPublished'],
    ['a closed work', { kind: 'closed_work' }, 'notPublicCeremony'],
    ['a rehearsal', { kind: 'rehearsal' }, 'notPublicCeremony'],
  ] as const)('refuses %s', async (_name, patch, blocker) => {
    edit(patch);
    signInAs('chapter_chairman');
    expect((await events.publicSiteState(EVENT)).blockers).toEqual([blocker]);
    await expect(events.setPublicSite(EVENT, true, CITY)).rejects.toMatchObject({
      reasonKey: `eventsPublicDb.errors.${blocker}`,
    });
    await expect(events.setPublicSite(EVENT, true, CITY)).rejects.toBeInstanceOf(ConflictError);
  });

  it('refuses a title in one language', async () => {
    const event = db.get('events', EVENT)!;
    edit({ translations: { en: event.translations.en! } });
    signInAs('chapter_chairman');
    expect((await events.publicSiteState(EVENT)).blockers).toEqual(['titleMissing']);
  });

  it.each([['a minor', '2015-01-01'] as const, ['of unknown age', null] as const])(
    'refuses an approver who is %s, who may still remove it',
    async (_name, birthDate) => {
      signInAs('chapter_chairman');
      await events.setPublicSite(EVENT, true, CITY);
      setBirthDate('chapter_chairman', birthDate);
      expect((await events.publicSiteState(EVENT)).blockers).toEqual(['adultOnly']);
      await expect(
        events.setPublicSite(EVENT, true, { en: 'Varna', bg: 'Варна' }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(events.setPublicSite(EVENT, false)).resolves.toMatchObject({ isPublic: false });
    },
  );

  it.each([
    ['en', { en: '', bg: 'София' }, 'cityRequired'],
    ['bg', { en: 'Sofia', bg: '  ' }, 'cityRequired'],
    ['en', { en: 'a'.repeat(81), bg: 'София' }, 'cityTooLong'],
  ] as const)('refuses a bad city (%s)', async (lang, city, key) => {
    signInAs('chapter_chairman');
    const error = await events.setPublicSite(EVENT, true, city).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors).toEqual({
      [`city.${lang}`]: `eventsPublicDb.errors.${key}`,
    });
  });

  it.each([
    ['the start', { startsAt: '2030-01-01T10:00:00.000Z' }],
    ['the end', { endsAt: '2030-01-02T10:00:00.000Z' }],
    ['the precision', { datePrecision: 'month' }],
    ['the kind', { kind: 'closed_work' }],
    ['the scope', { scope: 'national', chapterId: null }],
    ['the obligatory day', { obligatoryDay: 'devotional' }],
  ] as const)('takes the sign-off away when %s changes, for good', async (_name, patch) => {
    signInAs('sysadmin');
    await events.setPublicSite(EVENT, true, CITY);
    const before = db.get('events', EVENT)!;
    edit(patch);
    edit(before);
    expect(await events.publicSiteState(EVENT)).toMatchObject({
      isPublic: false,
      removedByEdit: true,
      city: CITY,
    });
  });

  it('keeps it when only what the site does not show changes, and when cancelled', async () => {
    signInAs('chapter_chairman');
    await events.setPublicSite(EVENT, true, CITY);
    edit({ capacity: 20 });
    await events.cancel(EVENT, 'Demo reason');
    expect((await events.publicSiteState(EVENT)).isPublic).toBe(true);
  });
});
