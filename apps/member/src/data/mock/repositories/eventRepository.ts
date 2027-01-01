import {
  can,
  canCreateEvent,
  canPublishNewEvent,
  canViewAttendance,
  canViewEvent,
  eventTarget,
  isOwnOpenEvent,
} from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { DB_LIMITS } from '@/domain/limits';
import type { EventRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import type { ObligatoryDayIdeaRow } from '@/data/store/schema';
import { buildCalendar } from '@/domain/rules/calendar';
import {
  canRecordAttendanceAt,
  countGoing,
  evaluateRsvp,
  hasEventEnded,
  RSVP_REJECTION_MESSAGE_KEYS,
} from '@/domain/rules/events';
import { participantAccess, visibleParticipantStatuses } from '@/domain/rules/participants';
import {
  computeTranslationStatus,
  fieldWithFallback,
  titleWithFallback,
} from '@/domain/rules/translations';
import {
  attendanceRecordsSchema,
  cancelEventSchema,
  capacitySchema,
  eventCreateSchema,
  eventImageSchema,
  eventInputSchema,
  eventNoteSchema,
  eventReadyIssues,
  rsvpStatusSchema,
} from '@/domain/schemas';
import {
  MAX_GUESTS_PER_MEMBER,
  OBLIGATORY_DAY_IDS,
  OBLIGATORY_GUIDE_LIMITS,
  PARTICIPANT_VISIBILITIES,
  isClosedEventKind,
  type AttendanceEntry,
  type AttendanceRecord,
  type AuditAction,
  type AuditMetadataValue,
  type CalendarExport,
  type Event,
  type EventInput,
  type EventNote,
  type EventPromptList,
  type EventView,
  type ID,
  type MessageParam,
  type ObligatoryDayEvent,
  type ObligatoryDayGuide,
  type ObligatoryDayIdea,
  type Participant,
  type RSVP,
  type Subject,
} from '@/domain';
import { toSofiaDateKey, toSofiaMonthKey } from '@/i18n/format';
import { vmsg } from '@/i18n/validation';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';
import { STORAGE_KEYS, sessionStore } from '@/lib/storage';
import { z } from 'zod';

import { assertNoFieldErrors, matchesSearch, msg, personRef, validateInput } from '../helpers';
import { isLocalTo } from '../services/audience';
import { dateText, participantVisibilityLabel } from '../services/labels';
import { notifyUsers } from '../services/notify';
import { activeUserSubjects } from '../services/subjects';
import { toEventView, totalsForEvent } from '../services/views';
import { createMockEventPublicMethods } from './eventPublic';

/**
 * Events, RSVPs, attendance and organizer notes — emulated FastAPI endpoints with server-side
 * policy checks, RSVP rules (deadline, capacity, cancelled/draft/past), audit entries and
 * notifications (published → audience, updated/cancelled → people who replied going/maybe).
 */

const RSVP_ORDER: Record<RSVP['status'], number> = { going: 0, maybe: 1, not_going: 2 };

function requireActiveSubject(): Subject {
  const subject = requireSubject();
  if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
  return subject;
}

/** As internal.obligatory_day_guides_json: the seven days in their order. */
function guidesInOrder(): ObligatoryDayGuide[] {
  return OBLIGATORY_DAY_IDS.flatMap((day) => {
    const row = db.get('obligatoryDayGuides', day);
    return row
      ? [
          {
            day,
            window: { ...row.window },
            ideas: { bg: [...row.ideas.bg], en: [...row.ideas.en] },
            updatedAt: row.updatedAt,
          },
        ]
      : [];
  });
}

// eslint-disable-next-line no-control-regex -- the SQL rejects the same control characters
const GUIDE_CONTROL = /[\u0001-\u001F\u007F]/;

/** As internal.obligatory_day_ideas: 1 to 12 ideas, each 1 to 200 characters after trimming. */
function guideIdeas(values: readonly string[]): string[] | null {
  if (values.length < 1 || values.length > OBLIGATORY_GUIDE_LIMITS.ideas) return null;
  const out = values.map((value) => value.trim());
  return out.every(
    (v) => v.length >= 1 && v.length <= OBLIGATORY_GUIDE_LIMITS.idea && !GUIDE_CONTROL.test(v),
  )
    ? out
    : null;
}

/** As internal.obligatory_day_idea_text: one idea, trimmed; null when empty, too long or with a control character. */
function ideaText(value: string): string | null {
  const text = value.trim();
  return text.length >= 1 &&
    text.length <= OBLIGATORY_GUIDE_LIMITS.idea &&
    !GUIDE_CONTROL.test(text)
    ? text
    : null;
}

const NATIONAL_TARGET = { chapterId: null, level: 'national' } as const;

/** As internal.obligatory_day_editor: obligatory_day.manage at national scope. */
function requireGuideEditor(): Subject {
  const subject = requireActiveSubject();
  if (!can(subject, 'obligatory_day.manage', NATIONAL_TARGET)) {
    throw new ForbiddenError('permission_denied', 'obligatory_day.manage');
  }
  return subject;
}

function ideaView(row: ObligatoryDayIdeaRow, withProposer: boolean): ObligatoryDayIdea {
  return {
    id: row.id,
    day: row.day,
    body: row.body,
    status: row.status,
    reason: row.reason,
    proposer: withProposer && row.proposedBy ? personRef(row.proposedBy) : null,
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
  };
}

/** As internal.obligatory_day_ideas_mine_json: the caller's own, newest first, at most 50. */
function myIdeas(userId: ID): ObligatoryDayIdea[] {
  return db
    .list('obligatoryDayIdeas')
    .filter((row) => row.proposedBy === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
    .slice(0, 50)
    .map((row) => ideaView(row, false));
}

/** As internal.obligatory_day_idea_queue_json: the pending ones, oldest first, at most 200. */
function ideaQueue(): ObligatoryDayIdea[] {
  return db
    .list('obligatoryDayIdeas')
    .filter((row) => row.status === 'pending')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .slice(0, 200)
    .map((row) => ideaView(row, true));
}

function visibleEvent(subject: Subject, eventId: ID): Event {
  const event = db.get('events', eventId);
  if (!event || !canViewEvent(subject, event)) throw new NotFoundError('event', eventId);
  return event;
}

function rsvpsOf(eventId: ID): RSVP[] {
  return db.find('rsvps', (r) => r.eventId === eventId);
}

/**
 * No guests at a closed work or a rehearsal (owner 2026-12-28; SQL: events_guests_kind and
 * events_guests_clear): an event relabelled closed loses its guest limit and its replies their guests.
 * Returns the event to store; call inside the transaction that stores it.
 */
function withoutGuestsIfClosed(updated: Event): Event {
  if (!isClosedEventKind(updated.kind)) return updated;
  for (const rsvp of rsvpsOf(updated.id)) {
    if ((rsvp.guests ?? 0) > 0) db.upsert('rsvps', { ...rsvp, guests: 0 });
  }
  return (updated.guestsAllowed ?? 0) > 0 ? { ...updated, guestsAllowed: 0 } : updated;
}

/** `event.update` on the event's scope (the UI predicate `canManageEvent` also folds in "not cancelled"). */
function mayUpdate(subject: Subject, event: Event): boolean {
  return can(subject, 'event.update', eventTarget(event));
}

/** Wrong-state commands are conflicts (`PT409`), raised after the permission check. */
function assertNotCancelled(event: Event): void {
  if (event.status === 'cancelled') throw new ConflictError('eventsDb.errors.invalidTransition');
}

function invalidTransition(): never {
  throw new ConflictError('eventsDb.errors.invalidTransition');
}

/** What changed between two versions of an event, by M3 field group. */
function changedFields(before: Event, after: Event): { fields: string[]; material: boolean } {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const t = (e: Event, key: 'title' | 'summary' | 'description') => [
    e.translations.en?.[key] ?? '',
    e.translations.bg?.[key] ?? '',
  ];
  const timing = !same([before.startsAt, before.endsAt], [after.startsAt, after.endsAt]);
  const deadline = before.registrationDeadline !== after.registrationDeadline;
  const location = !same(before.location, after.location);
  const scope = before.scope !== after.scope || before.chapterId !== after.chapterId;
  const fields = [
    ...(!same(t(before, 'title'), t(after, 'title')) ? ['title'] : []),
    ...(!same(t(before, 'summary'), t(after, 'summary')) ? ['summary'] : []),
    ...(!same(t(before, 'description'), t(after, 'description')) ? ['description'] : []),
    ...(before.category !== after.category ? ['category'] : []),
    ...(before.kind !== after.kind ? ['kind'] : []),
    ...(timing ? ['schedule'] : []),
    ...(deadline ? ['registrationDeadline'] : []),
    ...(location ? ['location'] : []),
    ...(scope ? ['scope'] : []),
    ...(before.capacity !== after.capacity ? ['capacity'] : []),
    ...(before.participantVisibility !== after.participantVisibility
      ? ['participantVisibility']
      : []),
    ...(before.obligatoryDay !== after.obligatoryDay ? ['obligatoryDay'] : []),
  ];
  // A change of kind changes who may come (guests), so the repliers are told (owner follow-ups 2026-12-28).
  const kind = before.kind !== after.kind;
  return { fields, material: timing || deadline || location || scope || kind };
}

function assertChapterExists(chapterId: ID | null): void {
  if (chapterId && !db.get('chapters', chapterId)) {
    throw new ValidationError({ chapterId: 'messages.validation.unknownChapter' });
  }
}

function auditEvent(
  subject: Subject,
  action: AuditAction,
  event: Event,
  key: string,
  params: Record<string, MessageParam> = {},
  metadata: Record<string, AuditMetadataValue> = {},
  includeStatus = true,
): void {
  appendAudit(subject, {
    action,
    entityType: 'event',
    entityId: event.id,
    chapterId: event.chapterId,
    summary: msg(`messages.audit.${key}`, {
      title: titleWithFallback(event.translations),
      ...params,
    }),
    metadata: includeStatus ? { status: event.status, ...metadata } : metadata,
  });
}

/** People who should hear about a newly published event. */
function audienceOf(event: Event): ID[] {
  return activeUserSubjects()
    .filter((u) => canViewEvent(u.subject, event))
    .filter((u) => event.chapterId === null || isLocalTo(u.subject, [event.chapterId]))
    .map((u) => u.userId);
}

/** People who replied going / maybe (they get updates and cancellations). */
function interestedIn(eventId: ID): ID[] {
  return rsvpsOf(eventId)
    .filter((r) => r.status !== 'not_going')
    .map((r) => r.userId);
}

function eventLink(event: Event) {
  return { to: paths.eventDetail(event.id), entityType: 'event' as const, entityId: event.id };
}

function notifyPublished(subject: Subject, event: Event): void {
  notifyUsers(audienceOf(event), {
    category: 'events',
    title: msg('messages.notifications.eventPublished.title', {
      title: titleWithFallback(event.translations),
    }),
    body: msg('messages.notifications.eventPublished.body', {
      date: dateText(event.startsAt),
      summary: fieldWithFallback(event.translations, 'summary'),
    }),
    link: eventLink(event),
    actorId: subject.userId,
  });
}

function translationsOf(input: EventInput): Event['translations'] {
  const result: Event['translations'] = {};
  for (const locale of ['en', 'bg'] as const) {
    const value = input.translations[locale];
    if (value && (value.title || value.summary || value.description)) {
      result[locale] = {
        title: value.title,
        summary: value.summary,
        description: value.description,
      };
    }
  }
  return result;
}

function assertReadyToPublish(event: Pick<Event, 'translations' | 'location'>): void {
  assertNoFieldErrors(eventReadyIssues(event));
}

/** Member types on the chapter roster fallback of an attendance sheet (parents are excluded). */
const ATTENDEE_MEMBER_TYPES: ReadonlySet<string> = new Set(['active', 'senior', 'advisor']);

function eligibleAttendees(event: Event): ID[] {
  const ids = new Set<ID>();
  if (event.chapterId) {
    db.find('members', (m) => m.chapterId === event.chapterId).forEach((m) => ids.add(m.userId));
  }
  rsvpsOf(event.id).forEach((r) => ids.add(r.userId));
  db.find('attendance', (a) => a.eventId === event.id).forEach((a) => ids.add(a.userId));
  // The same predicate for every source (internal.event_eligible_attendees).
  return [...ids].filter((id) => {
    const member = db.get('members', id);
    return (
      !!member &&
      ATTENDEE_MEMBER_TYPES.has(member.memberType) &&
      db.get('users', id)?.status === 'active'
    );
  });
}

function attendanceSheet(event: Event): AttendanceEntry[] {
  const own = new Map(rsvpsOf(event.id).map((r) => [r.userId, r]));
  const records = new Map(
    db.find('attendance', (a) => a.eventId === event.id).map((a) => [a.userId, a]),
  );
  return eligibleAttendees(event)
    .map((userId): AttendanceEntry => {
      const member = db.require('members', userId, 'member');
      return {
        person: personRef(userId),
        chapterId: member.chapterId,
        rsvp: own.get(userId)?.status ?? null,
        record: records.get(userId) ?? null,
        guests: own.get(userId)?.status === 'going' ? (own.get(userId)?.guests ?? 0) : 0,
      };
    })
    .sort(
      (a, b) =>
        (a.rsvp ? RSVP_ORDER[a.rsvp] : 3) - (b.rsvp ? RSVP_ORDER[b.rsvp] : 3) ||
        a.person.displayName.en.localeCompare(b.person.displayName.en),
    );
}

/** Content changes that bump an event's revision (the trigger of M2i.1); an RSVP or the participant setting does not. */
const REVISION_FIELDS = new Set([
  'title',
  'summary',
  'description',
  'category',
  'kind',
  'schedule',
  'location',
  'scope',
  'capacity',
]);

/** `revision + 1` when a content field changed (or `force`), else the same revision. */
function nextRevision(before: Event, after: Event, force = false): number {
  const changed = changedFields(before, after).fields.some((f) => REVISION_FIELDS.has(f));
  return force || changed ? before.revision + 1 : before.revision;
}

/**
 * Who hears about a member-added event: the active holders of the Master Councillor, Chairman and Secretary roles whose
 * open assignment lists the chapter (the creator is dropped by the caller). No administrators and no ordinary members.
 */
const OPEN_EVENT_OFFICER_ROLES: ReadonlySet<string> = new Set(['ch_mc', 'ch_chairman', 'ch_sec']);

function chapterEventOfficers(chapterId: ID): ID[] {
  const activeIds = new Set(db.find('users', (u) => u.status === 'active').map((u) => u.id));
  return [
    ...new Set(
      db
        .find(
          'roleAssignments',
          (a) =>
            a.endedAt === null &&
            OPEN_EVENT_OFFICER_ROLES.has(a.role) &&
            a.scope.level === 'chapter' &&
            a.scope.chapterIds?.includes(chapterId) === true &&
            activeIds.has(a.userId),
        )
        .map((a) => a.userId),
    ),
  ].sort();
}

/** When a placeholder was filled in or dismissed: read from the audit entry (it names a person, this does not). */
function filledAtOf(event: Event): string {
  const entry = db
    .find(
      'auditLog',
      (a) =>
        a.entityId === event.id &&
        (a.action === 'event.details_filled' || a.action === 'event.placeholder_dismissed'),
    )
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  return entry?.at ?? event.updatedAt;
}

/** The first save of a placeholder wins; a later one hears when, never by whom. */
function assertPlaceholderOpen(event: Event, expectedRevision: number): void {
  if (!event.needsDetails) {
    throw new ConflictError('eventsOpenDb.errors.alreadyFilled', { filledAt: filledAtOf(event) });
  }
  if (event.revision !== expectedRevision) {
    throw new ConflictError('eventsOpenDb.errors.changedMeanwhile');
  }
}

/** Ids only: the title, the creator's name and any text stay out of the audit entry of an added event. */
function auditOpenEvent(subject: Subject, action: AuditAction, key: string, event: Event): void {
  appendAudit(subject, {
    action,
    entityType: 'event',
    entityId: event.id,
    chapterId: event.chapterId,
    summary: msg(`messages.audit.${key}`),
    metadata: { eventId: event.id, ...(event.chapterId ? { chapterId: event.chapterId } : {}) },
  });
}

const DAY_MS = 24 * 3600 * 1000;

/** The client's language (the API will read Accept-Language; the mock reads the stored choice). */
function requestLanguage(): 'en' | 'bg' {
  return sessionStore.get(STORAGE_KEYS.language) === 'bg' ? 'bg' : 'en';
}

// ---------------------------------------------------------------------------------------------

export function createMockEventRepository(): EventRepository {
  return {
    ...createMockEventPublicMethods(),

    list: (query = {}) =>
      mockCall((): EventView[] => {
        const subject = requireSubject();
        const now = clock.now();
        const when = query.when ?? 'upcoming';
        const includeDrafts = query.includeUnpublished === true || query.status === 'draft';
        return db
          .list('events')
          .filter((e) => canViewEvent(subject, e, now))
          .filter((e) => includeDrafts || e.status !== 'draft')
          .filter((e) => !query.status || query.status === 'all' || e.status === query.status)
          .filter((e) =>
            when === 'all'
              ? true
              : when === 'past'
                ? hasEventEnded(e, now)
                : !hasEventEnded(e, now),
          )
          .filter((e) => !query.scope || query.scope === 'all' || e.scope === query.scope)
          .filter((e) => !query.chapterId || e.chapterId === query.chapterId)
          .filter(
            (e) => !query.category || query.category === 'all' || e.category === query.category,
          )
          .filter((e) => !query.month || toSofiaMonthKey(e.startsAt) === query.month)
          .filter((e) =>
            matchesSearch(
              query.search,
              e.translations.en?.title,
              e.translations.bg?.title,
              e.translations.en?.summary,
              e.translations.bg?.summary,
            ),
          )
          .sort((a, b) =>
            when === 'past'
              ? b.startsAt.localeCompare(a.startsAt)
              : a.startsAt.localeCompare(b.startsAt),
          )
          .map((e) => toEventView(e, subject, now));
      }),

    get: (eventId) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        return toEventView(visibleEvent(subject, eventId), subject);
      }),

    create: (input) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const data = validateInput(eventCreateSchema, input);
        assertChapterExists(data.chapterId);
        if (!canCreateEvent(subject, { scope: data.scope, chapterId: data.chapterId })) {
          throw new ForbiddenError('permission_denied', 'event.create');
        }
        if (data.publish && !canPublishNewEvent(subject, data)) {
          throw new ForbiddenError('permission_denied', 'event.approve');
        }
        const translations = translationsOf(data);
        if (data.publish) assertReadyToPublish({ translations, location: data.location });
        const now = clock.nowIso();
        const scopeTarget = data.chapterId
          ? { chapterId: data.chapterId }
          : { level: 'national' as const };
        const event: Event = {
          id: createId('ev'),
          status: data.publish ? 'published' : 'draft',
          scope: data.scope,
          chapterId: data.chapterId,
          category: data.category,
          kind: data.kind,
          translations,
          translationStatus: computeTranslationStatus(
            'event',
            undefined,
            undefined,
            translations,
            can(subject, 'translation.review', scopeTarget),
          ),
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          location: data.location,
          organizerId: subject.userId,
          capacity: data.capacity,
          registrationDeadline: data.registrationDeadline,
          participantVisibility: data.participantVisibility,
          obligatoryDay: data.obligatoryDay ?? null,
          notes: [],
          cancelledReason: null,
          cancelledAt: null,
          publishedAt: data.publish ? now : null,
          imageUrl: null,
          datePrecision: 'exact',
          photos: [],
          photoCount: 0,
          createdBy: subject.userId,
          createdAt: now,
          updatedAt: now,
          needsDetails: false,
          revision: 1,
          addedByMember: false,
        };
        db.transaction(() => {
          db.upsert('events', event);
          auditEvent(subject, 'event.created', event, 'eventCreated');
          if (event.status === 'published') {
            auditEvent(subject, 'event.published', event, 'eventPublished');
            notifyPublished(subject, event);
          }
        });
        return toEventView(event, subject);
      }),

    update: (eventId, input) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        // The creator of a member-added event edits it while they may still add events (M2i); managers as before.
        const manager = mayUpdate(subject, event);
        if (!manager && !isOwnOpenEvent(subject, event))
          throw new ForbiddenError('permission_denied', 'event.update');
        assertNotCancelled(event);
        const data = validateInput(eventInputSchema, input);
        assertChapterExists(data.chapterId);
        // A creator who is not a manager neither moves the event nor changes who sees the participant list.
        if (!manager) {
          data.scope = event.scope;
          data.chapterId = event.chapterId;
          data.participantVisibility = event.participantVisibility;
          data.obligatoryDay = event.obligatoryDay;
        }
        const moved = data.scope !== event.scope || data.chapterId !== event.chapterId;
        if (moved && !canCreateEvent(subject, { scope: data.scope, chapterId: data.chapterId })) {
          throw new ForbiddenError('permission_denied', 'event.create');
        }
        if (
          moved &&
          (event.notes.length > 0 ||
            db.find('attendance', (a) => a.eventId === event.id).length > 0)
        ) {
          throw new ConflictError('eventsDb.errors.moveBlocked');
        }
        const translations = translationsOf(data);
        // A member-added event needs only a title in one language, also once it is published.
        if (event.status === 'published' && !event.addedByMember)
          assertReadyToPublish({ translations, location: data.location });
        const going = countGoing(rsvpsOf(event.id));
        if (data.capacity !== null && data.capacity < going) {
          throw new ValidationError({
            capacity: vmsg('messages.validation.capacityBelowGoing', { count: going }),
          });
        }
        const scopeTarget = data.chapterId
          ? { chapterId: data.chapterId }
          : { level: 'national' as const };
        const updated: Event = {
          ...event,
          scope: data.scope,
          chapterId: data.chapterId,
          category: data.category,
          kind: data.kind,
          translations,
          translationStatus: computeTranslationStatus(
            'event',
            event.translationStatus,
            event.translations,
            translations,
            can(subject, 'translation.review', scopeTarget),
          ),
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          location: data.location,
          capacity: data.capacity,
          registrationDeadline: data.registrationDeadline,
          participantVisibility: data.participantVisibility,
          obligatoryDay:
            data.obligatoryDay === undefined ? event.obligatoryDay : data.obligatoryDay,
          updatedAt: clock.nowIso(),
        };
        updated.revision = nextRevision(event, updated);
        const change = changedFields(event, updated);
        let stored = updated;
        db.transaction(() => {
          stored = withoutGuestsIfClosed(updated);
          db.upsert('events', stored);
          auditEvent(
            subject,
            'event.updated',
            updated,
            'eventUpdated',
            {},
            { fields: change.fields },
          );
          if (updated.capacity !== event.capacity) {
            auditEvent(
              subject,
              'event.capacity_changed',
              updated,
              updated.capacity === null ? 'eventCapacityUnlimited' : 'eventCapacityChanged',
              updated.capacity === null ? {} : { capacity: updated.capacity },
              { from: event.capacity, to: updated.capacity },
            );
          }
          if (updated.participantVisibility !== event.participantVisibility) {
            auditEvent(subject, 'event.visibility_changed', updated, 'eventVisibilityChanged', {
              visibility: participantVisibilityLabel(updated.participantVisibility),
            });
          }
          if (updated.status === 'published' && change.material) {
            notifyUsers(interestedIn(updated.id), {
              category: 'events',
              title: msg('messages.notifications.eventUpdated.title', {
                title: titleWithFallback(updated.translations),
              }),
              body: msg('messages.notifications.eventUpdated.body'),
              link: eventLink(updated),
              actorId: updated.addedByMember ? null : subject.userId,
            });
          }
        });
        return toEventView(stored, subject);
      }),

    addEvent: (input) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const data = validateInput(eventInputSchema, input);
        assertChapterExists(data.chapterId);
        // Only a chapter event of the caller's own chapter (`event.add` is held at chapter scope).
        const chapterId = data.chapterId;
        if (data.scope !== 'chapter' || !chapterId || !can(subject, 'event.add', { chapterId })) {
          throw new ForbiddenError('permission_denied', 'event.add');
        }
        const now = clock.now();
        const startsMs = Date.parse(data.startsAt);
        if (
          startsMs < now.getTime() - DB_LIMITS.EVENT_ADD_MAX_DAYS_BACK * DAY_MS ||
          startsMs > now.getTime() + DB_LIMITS.EVENT_ADD_MAX_DAYS_AHEAD * DAY_MS
        ) {
          throw new ValidationError(
            { startsAt: 'eventsOpenDb.errors.dateWindow' },
            'eventsOpenDb.errors.dateWindow',
          );
        }
        // Abuse guards: an hour, a day, and what one chapter may hold.
        const mine = db.find('events', (e) => e.addedByMember && e.createdBy === subject.userId);
        if (
          mine.filter((e) => Date.parse(e.createdAt) > now.getTime() - 3600 * 1000).length >=
          DB_LIMITS.EVENT_ADD_PER_HOUR
        ) {
          throw new ConflictError('accounts.errors.rateLimited');
        }
        if (
          mine.filter((e) => Date.parse(e.createdAt) > now.getTime() - DAY_MS).length >=
          DB_LIMITS.EVENT_ADD_PER_DAY
        ) {
          throw new ConflictError('eventsOpenDb.errors.dailyLimit');
        }
        if (
          db.find(
            'events',
            (e) =>
              e.addedByMember &&
              e.chapterId === chapterId &&
              e.status !== 'cancelled' &&
              Date.parse(e.endsAt) >= now.getTime(),
          ).length >= DB_LIMITS.EVENT_OPEN_UPCOMING_PER_CHAPTER
        ) {
          throw new ConflictError('eventsOpenDb.errors.chapterFull');
        }
        const translations = translationsOf(data);
        const stamp = clock.nowIso();
        const event: Event = {
          id: createId('ev'),
          status: 'published',
          scope: 'chapter',
          chapterId,
          category: data.category,
          kind: data.kind,
          translations,
          translationStatus: computeTranslationStatus(
            'event',
            undefined,
            undefined,
            translations,
            can(subject, 'translation.review', { chapterId }),
          ),
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          location: data.location,
          organizerId: subject.userId,
          capacity: null,
          registrationDeadline: null,
          participantVisibility: 'organizers',
          obligatoryDay: null,
          notes: [],
          cancelledReason: null,
          cancelledAt: null,
          publishedAt: stamp,
          // No picture on a member-added event.
          imageUrl: null,
          datePrecision: 'exact',
          photos: [],
          photoCount: 0,
          createdBy: subject.userId,
          createdAt: stamp,
          updatedAt: stamp,
          needsDetails: false,
          revision: 1,
          addedByMember: true,
        };
        db.transaction(() => {
          db.upsert('events', event);
          auditOpenEvent(subject, 'event.added', 'eventAdded', event);
          // Ids only and no actor: the notification must not name the creator to the officers.
          notifyUsers(
            chapterEventOfficers(chapterId).filter((id) => id !== subject.userId),
            {
              category: 'events',
              title: msg('messages.notifications.eventAdded.title'),
              body: msg('messages.notifications.eventAdded.body'),
              link: eventLink(event),
              actorId: null,
            },
          );
        });
        return toEventView(event, subject);
      }),

    fillEventDetails: (eventId, input, expectedRevision) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!can(subject, 'event.details.fill', eventTarget(event)))
          throw new ForbiddenError('permission_denied', 'event.details.fill');
        assertPlaceholderOpen(event, expectedRevision);
        // Validated as a draft: a title in one language, a later end, an https link. Scope and status are not taken.
        const data = validateInput(eventInputSchema, input);
        const translations = translationsOf(data);
        const updated: Event = {
          ...event,
          category: data.category,
          kind: data.kind,
          translations,
          translationStatus: computeTranslationStatus(
            'event',
            undefined,
            undefined,
            translations,
            can(subject, 'translation.review', eventTarget(event)),
          ),
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          location: data.location,
          datePrecision: 'exact',
          needsDetails: false,
          revision: event.revision + 1,
          updatedAt: clock.nowIso(),
        };
        let stored = updated;
        db.transaction(() => {
          stored = withoutGuestsIfClosed(updated);
          db.upsert('events', stored);
          // No notification: the event was published already, the other officers simply stop being asked.
          auditOpenEvent(subject, 'event.details_filled', 'eventDetailsFilled', updated);
        });
        return toEventView(stored, subject);
      }),

    dismissPlaceholder: (eventId, reason, expectedRevision) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const data = validateInput(cancelEventSchema, { reason });
        const event = visibleEvent(subject, eventId);
        if (!can(subject, 'event.details.fill', eventTarget(event)))
          throw new ForbiddenError('permission_denied', 'event.details.fill');
        assertPlaceholderOpen(event, expectedRevision);
        const now = clock.nowIso();
        const cancelled: Event = {
          ...event,
          status: 'cancelled',
          cancelledAt: now,
          cancelledReason: data.reason,
          needsDetails: false,
          revision: event.revision + 1,
          updatedAt: now,
        };
        db.transaction(() => {
          db.upsert('events', cancelled);
          auditOpenEvent(
            subject,
            'event.placeholder_dismissed',
            'eventPlaceholderDismissed',
            cancelled,
          );
        });
        return toEventView(cancelled, subject);
      }),

    myEventPrompts: () =>
      mockCall((): EventPromptList => {
        const subject = requireSubject();
        const now = clock.now();
        const mine = db
          .find(
            'events',
            (e) =>
              e.needsDetails &&
              e.status === 'published' &&
              Date.parse(e.endsAt) >= now.getTime() &&
              can(subject, 'event.details.fill', eventTarget(e), now),
          )
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
        return {
          total: mine.length,
          items: mine.slice(0, 50).map((e) => ({
            eventId: e.id,
            chapterId: e.chapterId,
            scope: e.scope,
            startsAt: e.startsAt,
            titleBg: e.translations.bg?.title ?? null,
            titleEn: e.translations.en?.title ?? null,
            revision: e.revision,
          })),
        };
      }),

    publish: (eventId) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!can(subject, 'event.approve', eventTarget(event)))
          throw new ForbiddenError('permission_denied', 'event.approve');
        if (event.status !== 'draft') invalidTransition();
        assertReadyToPublish(event);
        const now = clock.nowIso();
        const published: Event = {
          ...event,
          status: 'published',
          publishedAt: now,
          updatedAt: now,
        };
        db.transaction(() => {
          db.upsert('events', published);
          auditEvent(subject, 'event.published', published, 'eventPublished');
          notifyPublished(subject, published);
        });
        return toEventView(published, subject);
      }),

    cancel: (eventId, reason) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        // `event.cancel`, or the creator of a member-added event (M2i, the reason is required as always).
        if (!can(subject, 'event.cancel', eventTarget(event)) && !isOwnOpenEvent(subject, event))
          throw new ForbiddenError('permission_denied', 'event.cancel');
        if (event.status !== 'published') invalidTransition();
        const data = validateInput(cancelEventSchema, { reason });
        const now = clock.nowIso();
        const cancelled: Event = {
          ...event,
          status: 'cancelled',
          cancelledAt: now,
          cancelledReason: data.reason,
          updatedAt: now,
          revision: event.revision + 1,
        };
        db.transaction(() => {
          db.upsert('events', cancelled);
          auditEvent(subject, 'event.cancelled', cancelled, 'eventCancelled', {
            reason: data.reason,
          });
          notifyUsers(interestedIn(event.id), {
            category: 'events',
            title: msg('messages.notifications.eventCancelled.title', {
              title: titleWithFallback(event.translations),
            }),
            body: msg('messages.notifications.eventCancelled.body', { reason: data.reason }),
            link: eventLink(event),
            actorId: event.addedByMember ? null : subject.userId,
          });
        });
        return toEventView(cancelled, subject);
      }),

    setParticipantVisibility: (eventId, visibility) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!mayUpdate(subject, event))
          throw new ForbiddenError('permission_denied', 'event.update');
        assertNotCancelled(event);
        const value = validateInput(
          z.enum(PARTICIPANT_VISIBILITIES, { error: 'validation.selectOption' }),
          visibility,
        );
        if (value === event.participantVisibility) return toEventView(event, subject);
        const updated: Event = {
          ...event,
          participantVisibility: value,
          updatedAt: clock.nowIso(),
        };
        db.transaction(() => {
          db.upsert('events', updated);
          auditEvent(subject, 'event.visibility_changed', updated, 'eventVisibilityChanged', {
            visibility: participantVisibilityLabel(value),
          });
        });
        return toEventView(updated, subject);
      }),

    setCapacity: (eventId, capacity) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!mayUpdate(subject, event))
          throw new ForbiddenError('permission_denied', 'event.update');
        assertNotCancelled(event);
        const value = validateInput(z.object({ capacity: capacitySchema }), { capacity }).capacity;
        const going = countGoing(rsvpsOf(event.id));
        if (value !== null && value < going) {
          throw new ValidationError({
            capacity: vmsg('messages.validation.capacityBelowGoing', { count: going }),
          });
        }
        if (value === event.capacity) return toEventView(event, subject);
        const updated: Event = { ...event, capacity: value, updatedAt: clock.nowIso() };
        db.transaction(() => {
          db.upsert('events', updated);
          auditEvent(
            subject,
            'event.capacity_changed',
            updated,
            value === null ? 'eventCapacityUnlimited' : 'eventCapacityChanged',
            value === null ? {} : { capacity: value },
            { from: event.capacity, to: value },
          );
        });
        return toEventView(updated, subject);
      }),

    rsvp: (eventId, status, guests = 0) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        const requested = validateInput(rsvpStatusSchema, status);
        if (!can(subject, 'event.rsvp', { ownerId: subject.userId })) {
          throw new ForbiddenError('permission_denied', 'event.rsvp');
        }
        const decision = evaluateRsvp(
          {
            event,
            actorUserId: subject.userId,
            targetUserId: subject.userId,
            rsvps: rsvpsOf(event.id),
            now: clock.now(),
          },
          requested,
          guests,
        );
        if (!decision.allowed)
          throw new ConflictError(RSVP_REJECTION_MESSAGE_KEYS[decision.reason]);
        // M2j: guests come only with "going", at most as many as the event allows (SQL: rsvp_set)
        if (!Number.isInteger(guests) || guests < 0 || (guests > 0 && requested !== 'going')) {
          throw new ValidationError({ guests: vmsg('engagementDb.errors.guestsOnlyGoing') });
        }
        if (guests > (event.guestsAllowed ?? 0)) {
          throw new ValidationError({
            guests: vmsg('engagementDb.errors.guestsNotAllowed', {
              count: event.guestsAllowed ?? 0,
            }),
          });
        }
        const previous = db.get('rsvps', `${event.id}:${subject.userId}`);
        db.upsert('rsvps', {
          id: `${event.id}:${subject.userId}`,
          eventId: event.id,
          userId: subject.userId,
          status: requested,
          respondedAt: previous?.status === requested ? previous.respondedAt : clock.nowIso(),
          guests,
        });
        return toEventView(event, subject);
      }),

    setGuestsAllowed: (eventId, guestsAllowed) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        const mayEdit =
          mayUpdate(subject, event) ||
          (event.addedByMember &&
            event.createdBy === subject.userId &&
            can(subject, 'event.add', eventTarget(event)));
        if (!mayEdit) throw new ForbiddenError('permission_denied', 'event.update');
        if (
          !Number.isInteger(guestsAllowed) ||
          guestsAllowed < 0 ||
          guestsAllowed > MAX_GUESTS_PER_MEMBER
        ) {
          throw new ValidationError({ guestsAllowed: vmsg('engagementDb.errors.guestsAllowed') });
        }
        if (guestsAllowed > 0 && isClosedEventKind(event.kind)) {
          throw new ValidationError({
            guestsAllowed: vmsg('engagementDb.errors.guestsClosedKind'),
          });
        }
        assertNotCancelled(event);
        if ((event.guestsAllowed ?? 0) === guestsAllowed) return toEventView(event, subject);
        const updated: Event = { ...event, guestsAllowed, updatedAt: clock.nowIso() };
        db.transaction(() => {
          db.upsert('events', updated);
          auditEvent(
            subject,
            'event.guests_changed',
            updated,
            'eventGuestsChanged',
            { guests: guestsAllowed },
            { from: event.guestsAllowed ?? 0, to: guestsAllowed },
          );
        });
        return toEventView(updated, subject);
      }),

    myRsvp: (eventId) =>
      mockCall(() => {
        const subject = requireSubject();
        visibleEvent(subject, eventId);
        return db.get('rsvps', `${eventId}:${subject.userId}`) ?? null;
      }),

    listParticipants: (eventId) =>
      mockCall((): Participant[] => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        const now = clock.now();
        if (participantAccess(subject, event, now) !== 'list') {
          throw new ForbiddenError('permission_denied', 'event.participants.read');
        }
        const statuses = new Set(visibleParticipantStatuses(subject, event, now));
        return rsvpsOf(event.id)
          .filter((r) => statuses.has(r.status))
          .map((r): Participant => ({
            person: personRef(r.userId),
            chapterId: db.get('members', r.userId)?.chapterId ?? '',
            status: r.status,
            respondedAt: r.respondedAt,
            guests: r.guests ?? 0,
          }))
          .sort(
            (a, b) =>
              RSVP_ORDER[a.status] - RSVP_ORDER[b.status] ||
              a.person.displayName.en.localeCompare(b.person.displayName.en),
          );
      }),

    participantTotals: (eventId) =>
      mockCall(() => {
        const subject = requireSubject();
        return totalsForEvent(visibleEvent(subject, eventId));
      }),

    listAttendance: (eventId) =>
      mockCall((): AttendanceEntry[] => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!canViewAttendance(subject, event)) {
          throw new ForbiddenError('permission_denied', 'attendance.read');
        }
        return attendanceSheet(event);
      }),

    recordAttendance: (eventId, records) =>
      mockCall((): AttendanceEntry[] => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!can(subject, 'attendance.manage', eventTarget(event))) {
          throw new ForbiddenError('permission_denied', 'attendance.manage');
        }
        if (event.status !== 'published') invalidTransition();
        if (!canRecordAttendanceAt(event, clock.now())) {
          throw new ConflictError('messages.errors.attendanceNotStarted');
        }
        const data = validateInput(attendanceRecordsSchema, records);
        const eligible = new Set(eligibleAttendees(event));
        if (data.some((r) => !eligible.has(r.userId))) {
          throw new ValidationError(
            { records: 'messages.errors.attendanceNotEligible' },
            'messages.errors.attendanceNotEligible',
          );
        }
        const recordedAt = clock.nowIso();
        db.transaction(() => {
          for (const record of data) {
            const entry: AttendanceRecord = {
              id: `${event.id}:${record.userId}`,
              eventId: event.id,
              userId: record.userId,
              status: record.status,
              recordedBy: subject.userId,
              recordedAt,
            };
            db.upsert('attendance', entry);
          }
          auditEvent(
            subject,
            'attendance.recorded',
            event,
            'attendanceRecorded',
            { count: data.length },
            {
              count: data.length,
              present: data.filter((r) => r.status === 'present').length,
              absent: data.filter((r) => r.status === 'absent').length,
              excused: data.filter((r) => r.status === 'excused').length,
            },
            false,
          );
        });
        return attendanceSheet(event);
      }),

    setImage: (eventId, image) =>
      mockCall((): EventView => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!mayUpdate(subject, event))
          throw new ForbiddenError('permission_denied', 'event.update');
        assertNotCancelled(event);
        const src = image === null ? null : validateInput(eventImageSchema, image).src;
        const updated: Event = { ...event, imageUrl: src, updatedAt: clock.nowIso() };
        db.transaction(() => {
          db.upsert('events', updated);
          auditEvent(subject, 'event.updated', updated, 'eventUpdated', {}, { fields: ['image'] });
        });
        return toEventView(updated, subject);
      }),

    obligatoryDayGuides: () =>
      mockCall((): ObligatoryDayGuide[] => {
        requireActiveSubject();
        return guidesInOrder();
      }),

    setObligatoryDayGuide: (day, input) =>
      mockCall((): ObligatoryDayGuide[] => {
        const subject = requireGuideEditor();
        const row = db.get('obligatoryDayGuides', day);
        if (!row) throw new NotFoundError('setting', day);
        const fields: Record<string, string> = {};
        const window = { bg: input.window.bg.trim(), en: input.window.en.trim() };
        for (const lang of ['bg', 'en'] as const) {
          if (window[lang].length < 1 || window[lang].length > OBLIGATORY_GUIDE_LIMITS.window) {
            fields[`window.${lang}`] = 'validation.required';
          }
        }
        const ideas = {
          bg: guideIdeas(input.ideas.bg),
          en: guideIdeas(input.ideas.en),
        };
        if (!ideas.bg) fields['ideas.bg'] = 'dbCore.errors.invalidInput';
        if (!ideas.en) fields['ideas.en'] = 'dbCore.errors.invalidInput';
        if (Object.keys(fields).length > 0 || !ideas.bg || !ideas.en) {
          throw new ValidationError(fields, 'dbCore.errors.invalidInput');
        }
        db.transaction(() => {
          db.upsert('obligatoryDayGuides', {
            id: day,
            window,
            ideas: { bg: ideas.bg ?? [], en: ideas.en ?? [] },
            updatedAt: clock.nowIso(),
            updatedBy: subject.userId,
          });
          appendAudit(subject, {
            action: 'obligatory_day.guide_changed',
            entityType: 'setting',
            entityId: `obligatory_day_guide:${day}`,
            chapterId: null,
            summary: msg('messages.audit.obligatoryDayGuideChanged'),
            metadata: { day },
          });
        });
        return guidesInOrder();
      }),

    proposeObligatoryDayIdea: (day, body) =>
      mockCall((): ObligatoryDayIdea[] => {
        const subject = requireActiveSubject();
        if (!db.get('obligatoryDayGuides', day)) throw new NotFoundError('setting', day);
        const text = ideaText(body);
        if (!text)
          throw new ValidationError({ body: 'validation.required' }, 'dbCore.errors.invalidInput');
        const pending = db
          .list('obligatoryDayIdeas')
          .filter((row) => row.proposedBy === subject.userId && row.status === 'pending').length;
        if (pending >= OBLIGATORY_GUIDE_LIMITS.pending) {
          throw new ValidationError(
            { body: 'eventsDb.errors.tooManyIdeas' },
            'eventsDb.errors.tooManyIdeas',
          );
        }
        db.upsert('obligatoryDayIdeas', {
          id: createId('odi'),
          day,
          body: text,
          proposedBy: subject.userId,
          status: 'pending',
          reason: null,
          decidedBy: null,
          decidedAt: null,
          createdAt: clock.nowIso(),
        });
        return myIdeas(subject.userId);
      }),

    myObligatoryDayIdeas: () =>
      mockCall((): ObligatoryDayIdea[] => myIdeas(requireActiveSubject().userId)),

    obligatoryDayIdeaQueue: () =>
      mockCall((): ObligatoryDayIdea[] => {
        requireGuideEditor();
        return ideaQueue();
      }),

    decideObligatoryDayIdea: (id, decision) =>
      mockCall((): ObligatoryDayIdea[] => {
        const subject = requireGuideEditor();
        const row = db.get('obligatoryDayIdeas', id);
        if (!row) throw new NotFoundError('setting', id);
        if (row.status !== 'pending') throw new ConflictError('eventsDb.errors.ideaDecided');
        const now = clock.nowIso();
        const link = {
          to: paths.events(),
          entityType: 'setting' as const,
          entityId: `obligatory_day_idea:${id}`,
        };
        if (decision.kind === 'approve') {
          const bg = ideaText(decision.bg);
          const en = ideaText(decision.en);
          const fields: Record<string, string> = {};
          if (!bg) fields.bg = 'validation.required';
          if (!en) fields.en = 'validation.required';
          if (!bg || !en) throw new ValidationError(fields, 'dbCore.errors.invalidInput');
          const guide = db.get('obligatoryDayGuides', row.day);
          if (!guide) throw new NotFoundError('setting', row.day);
          if (
            guide.ideas.bg.length >= OBLIGATORY_GUIDE_LIMITS.ideas ||
            guide.ideas.en.length >= OBLIGATORY_GUIDE_LIMITS.ideas
          ) {
            throw new ValidationError(
              { bg: 'eventsDb.errors.guideFull' },
              'eventsDb.errors.guideFull',
            );
          }
          db.transaction(() => {
            db.upsert('obligatoryDayGuides', {
              ...guide,
              ideas: { bg: [...guide.ideas.bg, bg], en: [...guide.ideas.en, en] },
              updatedAt: now,
              updatedBy: subject.userId,
            });
            db.upsert('obligatoryDayIdeas', {
              ...row,
              status: 'approved',
              decidedBy: subject.userId,
              decidedAt: now,
            });
            appendAudit(subject, {
              action: 'obligatory_day.idea_approved',
              entityType: 'setting',
              entityId: `obligatory_day_idea:${id}`,
              chapterId: null,
              summary: msg('messages.audit.obligatoryDayIdeaApproved'),
              metadata: { day: row.day, proposalId: id },
            });
            if (row.proposedBy) {
              notifyUsers([row.proposedBy], {
                category: 'approvals',
                title: msg('messages.notifications.obligatoryIdeaApproved.title'),
                body: msg('messages.notifications.obligatoryIdeaApproved.body'),
                link,
                actorId: subject.userId,
              });
            }
          });
        } else {
          const reason = decision.reason.trim() || null;
          if (reason && reason.length > OBLIGATORY_GUIDE_LIMITS.reason) {
            throw new ValidationError(
              { reason: 'dbCore.errors.invalidInput' },
              'dbCore.errors.invalidInput',
            );
          }
          db.transaction(() => {
            db.upsert('obligatoryDayIdeas', {
              ...row,
              status: 'rejected',
              reason,
              decidedBy: subject.userId,
              decidedAt: now,
            });
            appendAudit(subject, {
              action: 'obligatory_day.idea_rejected',
              entityType: 'setting',
              entityId: `obligatory_day_idea:${id}`,
              chapterId: null,
              summary: msg('messages.audit.obligatoryDayIdeaRejected'),
              metadata: { day: row.day, proposalId: id },
            });
            if (row.proposedBy) {
              notifyUsers([row.proposedBy], {
                category: 'approvals',
                title: msg('messages.notifications.obligatoryIdeaRejected.title'),
                body: msg('messages.notifications.obligatoryIdeaRejected.body'),
                link,
                actorId: subject.userId,
              });
            }
          });
        }
        return ideaQueue();
      }),

    obligatoryDayEvents: (year) =>
      mockCall((): ObligatoryDayEvent[] => {
        const subject = requireSubject();
        if (!Number.isInteger(year) || year < 2000 || year > 2100) {
          throw new ValidationError({ year: 'validation.invalid' });
        }
        const now = clock.now();
        return db
          .list('events')
          .filter((e) => canViewEvent(subject, e, now))
          .filter((e) => e.status === 'published' && e.obligatoryDay !== null)
          .filter((e) => Number(toSofiaDateKey(e.startsAt).slice(0, 4)) === year)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((e): ObligatoryDayEvent => {
            const en = e.translations.en?.title ?? e.translations.bg?.title ?? '';
            const bg = e.translations.bg?.title ?? e.translations.en?.title ?? '';
            return {
              eventId: e.id,
              chapterId: e.chapterId,
              scope: e.scope,
              day: e.obligatoryDay as NonNullable<Event['obligatoryDay']>,
              title: { en, bg },
              startsAt: e.startsAt,
              endsAt: e.endsAt,
            };
          });
      }),

    addNote: (eventId, body) =>
      mockCall((): EventNote => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (!mayUpdate(subject, event))
          throw new ForbiddenError('permission_denied', 'event.update');
        assertNotCancelled(event);
        const data = validateInput(eventNoteSchema, { body });
        const note: EventNote = {
          id: createId('note'),
          authorId: subject.userId,
          body: data.body,
          createdAt: clock.nowIso(),
        };
        db.transaction(() => {
          db.update('events', event.id, (current) => ({
            ...current,
            notes: [...current.notes, note],
          }));
          auditEvent(subject, 'event.note_added', event, 'eventNoteAdded');
        });
        return note;
      }),

    exportCalendar: (eventId) =>
      mockCall((): CalendarExport => {
        const subject = requireSubject();
        const event = visibleEvent(subject, eventId);
        if (event.status === 'draft') invalidTransition();
        return buildCalendar(event, { language: requestLanguage(), now: clock.nowIso() });
      }),
  };
}
