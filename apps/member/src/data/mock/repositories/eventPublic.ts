import { can, canViewEvent, eventTarget } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { EventPublicState, EventRepository } from '@/data/repositories/eventRepository';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import type { EventPublicRecord } from '@/data/store/schema';
import { titleWithFallback } from '@/domain/rules/translations';
import type { Event, ID, LocalizedText, Subject } from '@/domain';
import { clock } from '@/lib/clock';

import { msg, personRef } from '../helpers';
import { isAdultUser } from '../services/ages';

/**
 * Mock twin of 20260101997010 and 997020 (the public sign-off of an event), with the same error keys.
 * The SQL trigger that takes the sign-off away after an edit is the subscription at the end.
 */

type Blocker = EventPublicState['blockers'][number];

/** What the website shows of an event, apart from its city and whether it is cancelled. */
const shownOnSite = (e: Event) =>
  JSON.stringify([
    e.translations.en?.title ?? '',
    e.translations.bg?.title ?? '',
    e.startsAt,
    e.endsAt,
    e.datePrecision,
    e.kind,
    e.scope,
    e.chapterId,
    e.obligatoryDay,
  ]);

/** `internal.events_actor` and `internal.event_load`: active accounts; unreadable is not found. */
function load(eventId: ID): { subject: Subject; event: Event } {
  const subject = requireSubject();
  if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
  const event = db.get('events', eventId);
  if (!event || !canViewEvent(subject, event)) throw new NotFoundError('event', eventId);
  return { subject, event };
}

const mayApprove = (subject: Subject, event: Event) =>
  can(subject, 'event.approve', eventTarget(event));

/** `internal.event_public_blockers`, in the same order. */
function blockersOf(subject: Subject, event: Event): Blocker[] {
  const list: Array<Blocker | false> = [
    !isAdultUser(subject.userId, clock.now()) && 'adultOnly',
    event.status !== 'published' && 'notPublished',
    event.kind !== 'public_ceremony' && 'notPublicCeremony',
    !(event.translations.en?.title.trim() && event.translations.bg?.title.trim()) && 'titleMissing',
  ];
  return list.filter((blocker): blocker is Blocker => blocker !== false);
}

/** `internal.event_public_json`. */
function stateJson(subject: Subject, event: Event): EventPublicState {
  const record = db.get('eventPublic', event.id);
  const canChange = mayApprove(subject, event);
  const isPublic = !!record?.approvedAt;
  const last = db
    .find(
      'auditLog',
      (a) =>
        a.entityType === 'event' &&
        a.entityId === event.id &&
        (a.action === 'event.public_approved' || a.action === 'event.public_withdrawn'),
    )
    .at(-1);
  const chapter = event.chapterId ? db.get('chapters', event.chapterId) : undefined;
  return {
    eventId: event.id,
    isPublic,
    approvedAt: record?.approvedAt ?? null,
    approvedBy: canChange && record?.approvedBy ? personRef(record.approvedBy) : null,
    city: { en: record?.city.en ?? '', bg: record?.city.bg ?? '' },
    chapterCity: { en: chapter?.city.en ?? '', bg: chapter?.city.bg ?? '' },
    canChange,
    blockers: canChange ? blockersOf(subject, event) : [],
    removedByEdit: canChange && !isPublic && last?.action === 'event.public_approved',
  };
}

function cityErrors(city: { en: string; bg: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const lang of ['en', 'bg'] as const) {
    if (!city[lang]) errors[`city.${lang}`] = 'eventsPublicDb.errors.cityRequired';
    else if (city[lang].length > 80) errors[`city.${lang}`] = 'eventsPublicDb.errors.cityTooLong';
  }
  return errors;
}

function store(subject: Subject, event: Event, record: EventPublicRecord, on: boolean): void {
  db.transaction(() => {
    db.upsert('eventPublic', record);
    appendAudit(subject, {
      action: on ? 'event.public_approved' : 'event.public_withdrawn',
      entityType: 'event',
      entityId: event.id,
      chapterId: event.chapterId,
      summary: msg(`eventsPublicDb.audit.${on ? 'approved' : 'withdrawn'}`, {
        title: titleWithFallback(event.translations),
      }),
      metadata: { eventId: event.id },
    });
  });
}

function setPublic(eventId: ID, on: boolean, city: LocalizedText | undefined): EventPublicState {
  const { subject, event } = load(eventId);
  if (!mayApprove(subject, event)) {
    throw new ForbiddenError('permission_denied', 'event.approve');
  }
  const record = db.get('eventPublic', eventId);
  if (!on) {
    if (record?.approvedAt) {
      store(subject, event, { ...record, approvedBy: null, approvedAt: null }, false);
    }
    return stateJson(subject, event);
  }
  const [blocker] = blockersOf(subject, event);
  if (blocker === 'adultOnly') throw new ForbiddenError('permission_denied', 'event.approve');
  if (blocker) throw new ConflictError(`eventsPublicDb.errors.${blocker}`);
  const next = { en: (city?.en ?? '').trim(), bg: (city?.bg ?? '').trim() };
  const errors = cityErrors(next);
  if (Object.keys(errors).length > 0) {
    throw new ValidationError(errors, 'eventsPublicDb.errors.invalidInput');
  }
  // the same city again changes and records nothing
  if (record?.approvedAt && record.city.en === next.en && record.city.bg === next.bg) {
    return stateJson(subject, event);
  }
  const approved = {
    id: eventId,
    approvedBy: subject.userId,
    approvedAt: clock.nowIso(),
    city: next,
    shown: shownOnSite(event),
  };
  store(subject, event, approved, true);
  return stateJson(subject, event);
}

/** The trigger `events_public_reset`: an edit by any path that changes what is shown clears it. */
db.subscribe((change) => {
  if (!change.collections.includes('events')) return;
  for (const record of db.find('eventPublic', (r) => r.approvedAt !== null)) {
    const event = db.get('events', record.id);
    if (event && shownOnSite(event) !== record.shown) {
      db.upsert('eventPublic', { ...record, approvedBy: null, approvedAt: null });
    }
  }
});

export function createMockEventPublicMethods(): Pick<
  EventRepository,
  'publicSiteState' | 'setPublicSite'
> {
  return {
    publicSiteState: (eventId) =>
      mockCall(() => {
        const { subject, event } = load(eventId);
        return stateJson(subject, event);
      }),
    setPublicSite: (eventId, on, city) => mockCall(() => setPublic(eventId, on, city)),
  };
}
