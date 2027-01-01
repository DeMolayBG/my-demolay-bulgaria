/** M5.10 integration test: the public sign-off of an event answers each persona as the mock does. */
import { afterAll, describe, expect, it } from 'vitest';

import { ForbiddenError, ValidationError } from '@/data/errors';
import { idempotent } from '@/data/requestId';
import type { EventInput } from '@/domain';

import { disposeAll, signIn } from '../testing/peopleStack';

afterAll(() => disposeAll());

const CHAPTER_1 = 'c0a00000-0000-4000-8000-000000000001';
const CITY = { en: 'Sofia', bg: 'София' };
const DAY = 86_400_000;

const input = (): EventInput => ({
  translations: {
    en: { title: 'Public integration ceremony', summary: 'Demo', description: 'Demo' },
    bg: { title: 'Открита демо церемония', summary: 'Демо', description: 'Демо' },
  },
  scope: 'chapter',
  chapterId: CHAPTER_1,
  category: 'ceremony',
  kind: 'public_ceremony',
  startsAt: new Date(Date.now() + 40 * DAY).toISOString(),
  endsAt: new Date(Date.now() + 40 * DAY + 3_600_000).toISOString(),
  location: {
    name: { en: 'Demo hall', bg: 'Демо зала' },
    address: { en: '', bg: '' },
    online: false,
    url: null,
  },
  capacity: null,
  registrationDeadline: null,
  participantVisibility: 'members',
});

describe('the public sign-off of an event', () => {
  it('is shown, refused, taken away by an edit and removed as in the mock', async () => {
    const chairman = await signIn('u-advisor');
    const event = await idempotent(() => chairman.events.create({ ...input(), publish: true }));
    const id = event.id;
    try {
      for (const key of ['u-member', 'u-parent', 'u-officer', 'u-treasurer']) {
        const other = await signIn(key);
        await expect(other.events.publicSiteState(id), key).resolves.toMatchObject({
          canChange: false,
          blockers: [],
          approvedBy: null,
        });
        await expect(
          idempotent(() => other.events.setPublicSite(id, true, CITY)),
          key,
        ).rejects.toBeInstanceOf(ForbiddenError);
      }
      await expect(chairman.events.publicSiteState(id)).resolves.toMatchObject({
        canChange: true,
        isPublic: false,
        blockers: [],
      });
      await expect(
        idempotent(() => chairman.events.setPublicSite(id, true, { en: '', bg: 'София' })),
      ).rejects.toMatchObject({
        fieldErrors: { 'city.en': 'eventsPublicDb.errors.cityRequired' },
      });
      await expect(
        idempotent(() => chairman.events.setPublicSite(id, true)),
      ).rejects.toBeInstanceOf(ValidationError);

      const shown = await idempotent(() => chairman.events.setPublicSite(id, true, CITY));
      expect(shown).toMatchObject({ isPublic: true, city: CITY, removedByEdit: false });

      await idempotent(() => chairman.events.update(id, { ...input(), kind: 'closed_work' }));
      await expect(chairman.events.publicSiteState(id)).resolves.toMatchObject({
        isPublic: false,
        removedByEdit: true,
        blockers: ['notPublicCeremony'],
      });
      await expect(
        idempotent(() => chairman.events.setPublicSite(id, true, CITY)),
      ).rejects.toMatchObject({ reasonKey: 'eventsPublicDb.errors.notPublicCeremony' });
    } finally {
      await idempotent(() => chairman.events.cancel(id, 'Integration test cleanup'));
    }
  });
});
