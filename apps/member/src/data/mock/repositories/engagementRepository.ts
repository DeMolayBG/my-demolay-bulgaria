import {
  announcementTarget,
  can,
  canEditAnnouncement,
  canViewAnnouncement,
  canViewEvent,
  eventTarget,
  isLeadershipFor,
} from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { EngagementRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import type { PollRow } from '@/data/store/schema';
import {
  ACK_REMINDER_DAYS,
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_MAX,
  POLL_QUESTION_MAX,
  type Announcement,
  type AnnouncementView,
  type AudienceScope,
  type Event,
  type ID,
  type Poll,
  type PollInput,
  type PollTarget,
  type PostAckStatus,
  type Subject,
} from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import { titleWithFallback } from '@/domain/rules/translations';
import { vmsg } from '@/i18n/validation';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';

import { chapterName, displayNameOf, msg } from '../helpers';
import { minorPushBlocked, minorPushOff } from '../services/minorPush';
import { toAnnouncementView } from '../services/views';
import { audienceRecipients } from './postRepository';

/**
 * Engagement (M2j) for the demo: the same rules and error keys as band 99. Delivery is the mock's
 * notification path; the important flag and the reminders are not re-sent here.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function visiblePost(subject: Subject, postId: ID): Announcement {
  const post = db.get('announcements', postId);
  if (!post || !canViewAnnouncement(subject, post)) throw new NotFoundError('announcement', postId);
  return post;
}

function visibleEvent(subject: Subject, eventId: ID): Event {
  const event = db.get('events', eventId);
  if (!event || !canViewEvent(subject, event)) throw new NotFoundError('event', eventId);
  return event;
}

function mayPublish(subject: Subject, post: Pick<Announcement, 'audience' | 'chapterId'>): boolean {
  return can(subject, 'post.publish', announcementTarget(post));
}

/** Important posts left for an audience in the rolling 7 days (SQL: internal.important_left). */
export function importantLeft(scope: AudienceScope, chapterIds: ID[], exclude?: ID): number {
  const since = clock.now().getTime() - 7 * DAY_MS;
  const recent = db.find(
    'announcements',
    (p) =>
      !!p.important &&
      (p.status === 'published' || p.status === 'archived') &&
      p.id !== exclude &&
      !!p.publishedAt &&
      new Date(p.publishedAt).getTime() > since,
  );
  const national = scope === 'national' || scope === 'europe';
  const used = national
    ? recent.filter((p) => p.audience.scope === 'national' || p.audience.scope === 'europe').length
    : Math.max(
        0,
        ...chapterIds.map((c) => recent.filter((p) => p.audience.chapterIds.includes(c)).length),
      );
  return DB_LIMITS.IMPORTANT_PER_AUDIENCE_PER_WEEK - used;
}

export function assertImportantCap(post: Announcement): void {
  if (importantLeft(post.audience.scope, post.audience.chapterIds, post.id) <= 0) {
    throw new ConflictError('engagementDb.errors.importantCap');
  }
}

/** Readers asked to confirm: the post's audience without its author and without parents. */
function ackAudience(post: Announcement): ID[] {
  return audienceRecipients(post).filter(
    (id) => id !== post.authorId && db.get('members', id)?.memberType !== 'parent',
  );
}

function ackLists(post: Announcement) {
  const people = ackAudience(post).map((userId) => {
    const member = db.get('members', userId);
    const chapterId = member?.chapterId ?? null;
    return {
      userId,
      displayName: displayNameOf(userId),
      chapterId,
      chapterName: chapterName(chapterId),
      ackedAt: db.get('postAcks', `${post.id}:${userId}`)?.ackedAt ?? null,
    };
  });
  return {
    ackedList: people
      .filter((p) => p.ackedAt !== null)
      .sort((a, b) => (a.ackedAt ?? '').localeCompare(b.ackedAt ?? '')),
    pendingList: people
      .filter((p) => p.ackedAt === null)
      .sort((a, b) => a.displayName.en.localeCompare(b.displayName.en)),
  };
}

interface PollRights {
  manage: boolean;
  names: boolean;
  open: boolean;
}

function pollRights(
  subject: Subject,
  row: Pick<PollRow, 'postId' | 'eventId' | 'createdBy'>,
): PollRights {
  if (row.postId) {
    const post = visiblePost(subject, row.postId);
    return {
      manage: post.status !== 'archived' && canEditAnnouncement(subject, post),
      names:
        row.createdBy === subject.userId ||
        isLeadershipFor(subject, post.audience.scope, post.audience.chapterIds) ||
        mayPublish(subject, post),
      open: post.status === 'published',
    };
  }
  const event = visibleEvent(subject, row.eventId ?? '');
  return {
    manage:
      event.status !== 'cancelled' &&
      (can(subject, 'event.update', eventTarget(event)) ||
        (event.addedByMember &&
          event.createdBy === subject.userId &&
          can(subject, 'event.add', eventTarget(event)))),
    names:
      row.createdBy === subject.userId ||
      can(subject, 'event.participants.read', eventTarget(event)),
    open: event.status === 'published',
  };
}

function isClosed(row: PollRow): boolean {
  return row.closedEarlyAt !== null || new Date(row.closesAt).getTime() <= clock.now().getTime();
}

function toPoll(subject: Subject, row: PollRow): Poll {
  const rights = pollRights(subject, row);
  const votes = db.find('pollVotes', (v) => v.pollId === row.id);
  const mine = votes.filter((v) => v.userId === subject.userId).map((v) => v.optionId);
  const closed = isClosed(row);
  const show = closed || mine.length > 0 || rights.manage || rights.names;
  // An anonymous poll never returns a voter, to anyone.
  const names = row.results === 'named' && rights.names;
  return {
    id: row.id,
    postId: row.postId,
    eventId: row.eventId,
    question: row.question,
    kind: row.kind,
    maxChoices: row.maxChoices,
    results: row.results,
    closesAt: row.closesAt,
    closedEarlyAt: row.closedEarlyAt,
    closed,
    createdBy: row.createdBy,
    canManage: rights.manage,
    canVote: !closed && rights.open,
    canSeeNames: names,
    hasVotes: votes.length > 0,
    myChoices: [...mine].sort(),
    voterCount: show ? new Set(votes.map((v) => v.userId)).size : null,
    options: row.options.map((o, position) => ({
      id: o.id,
      position,
      label: o.label,
      count: show ? votes.filter((v) => v.optionId === o.id).length : null,
      voters: names
        ? votes
            .filter((v) => v.optionId === o.id)
            .map((v) => ({ userId: v.userId, displayName: displayNameOf(v.userId) }))
            .sort((a, b) => a.displayName.en.localeCompare(b.displayName.en))
        : null,
    })),
  };
}

function targetRow(target: PollTarget, targetId: ID): PollRow | undefined {
  return db.find('polls', (p) => (target === 'post' ? p.postId : p.eventId) === targetId)[0];
}

function validatePoll(input: PollInput, eventStartsAt: string | null): void {
  const q = { bg: input.question.bg.trim(), en: input.question.en.trim() };
  const closes = new Date(input.closesAt).getTime();
  if (Number.isNaN(closes) || closes <= clock.now().getTime()) {
    throw new ValidationError({ closesAt: vmsg('engagementDb.errors.pollClosesAt') });
  }
  if (eventStartsAt && closes > new Date(eventStartsAt).getTime()) {
    throw new ValidationError({ closesAt: vmsg('engagementDb.errors.pollAfterEvent') });
  }
  if ((!q.bg && !q.en) || q.bg.length > POLL_QUESTION_MAX || q.en.length > POLL_QUESTION_MAX) {
    throw new ValidationError({ question: vmsg('engagementDb.errors.pollQuestion') });
  }
  if (input.options.length < POLL_MIN_OPTIONS || input.options.length > POLL_MAX_OPTIONS) {
    throw new ValidationError({ options: vmsg('engagementDb.errors.pollOptions') });
  }
  if (
    input.options.some(
      (o) =>
        (!o.label.bg.trim() && !o.label.en.trim()) ||
        o.label.bg.length > POLL_OPTION_MAX ||
        o.label.en.length > POLL_OPTION_MAX,
    )
  ) {
    throw new ValidationError({ options: vmsg('engagementDb.errors.pollOptionLabel') });
  }
  if (
    input.kind === 'multiple' &&
    input.maxChoices !== null &&
    (input.maxChoices < 2 || input.maxChoices > input.options.length)
  ) {
    throw new ValidationError({ maxChoices: vmsg('engagementDb.errors.pollMaxChoices') });
  }
}

export function createMockEngagementRepository(): EngagementRepository {
  return {
    importantCap: (scope, chapterIds) =>
      mockCall(() => {
        const subject = requireSubject();
        const target = {
          audience: { scope, chapterIds, visibility: 'all_members' as const },
          chapterId: chapterIds[0] ?? null,
        };
        return {
          cap: DB_LIMITS.IMPORTANT_PER_AUDIENCE_PER_WEEK,
          left: mayPublish(subject, target) ? Math.max(0, importantLeft(scope, chapterIds)) : null,
        };
      }),

    setPostEngagement: (postId, input) =>
      mockCall((): AnnouncementView => {
        const subject = requireSubject();
        const post = visiblePost(subject, postId);
        if (input.ackReminderDays !== null && !ACK_REMINDER_DAYS.includes(input.ackReminderDays)) {
          throw new ValidationError({ ackReminderDays: vmsg('engagementDb.errors.reminderDays') });
        }
        if (post.status === 'archived' || !canEditAnnouncement(subject, post)) {
          throw new ForbiddenError('permission_denied');
        }
        const important = post.important ?? false;
        if (input.important !== important && !mayPublish(subject, post)) {
          throw new ForbiddenError('permission_denied', 'post.publish');
        }
        const days = input.ackRequired ? input.ackReminderDays : null;
        if (
          input.important === important &&
          input.ackRequired === (post.ackRequired ?? false) &&
          days === (post.ackReminderDays ?? null)
        ) {
          return toAnnouncementView(post, subject);
        }
        if (input.important && !important && post.status === 'published') assertImportantCap(post);
        const updated: Announcement = {
          ...post,
          important: input.important,
          ackRequired: input.ackRequired,
          ackReminderDays: days,
          updatedAt: clock.nowIso(),
        };
        db.transaction(() => {
          db.upsert('announcements', updated);
          appendAudit(subject, {
            action: 'post.engagement_set',
            entityType: 'announcement',
            entityId: post.id,
            chapterId: post.chapterId,
            summary: msg('messages.audit.postEngagementSet', {
              title: titleWithFallback(post.translations),
            }),
            metadata: { important: input.important, ackRequired: input.ackRequired },
          });
        });
        return toAnnouncementView(updated, subject);
      }),

    ack: (postId) =>
      mockCall(() => {
        const subject = requireSubject();
        const post = visiblePost(subject, postId);
        if (post.status !== 'published' || !post.ackRequired) {
          throw new ConflictError('engagementDb.errors.ackNotAsked');
        }
        const id = `${postId}:${subject.userId}`;
        const existing = db.get('postAcks', id);
        if (existing) return { postId, ackedAt: existing.ackedAt };
        const ackedAt = clock.nowIso();
        db.upsert('postAcks', { id, postId, userId: subject.userId, ackedAt });
        return { postId, ackedAt };
      }),

    ackStatus: (postId) =>
      mockCall((): PostAckStatus => {
        const subject = requireSubject();
        const post = visiblePost(subject, postId);
        if (!post.ackRequired) {
          return {
            postId,
            audience: 0,
            acked: 0,
            named: false,
            ackedList: null,
            pendingList: null,
          };
        }
        const audience = ackAudience(post);
        // owner 2026-12-28: every reader of an important post sees the names (SQL post_ack_status)
        const named =
          !!post.important || post.authorId === subject.userId || mayPublish(subject, post);
        const lists = named ? ackLists(post) : null;
        return {
          postId,
          audience: audience.length,
          acked: audience.filter((id) => db.get('postAcks', `${postId}:${id}`)).length,
          named,
          ackedList: lists?.ackedList ?? null,
          pendingList: lists?.pendingList ?? null,
        };
      }),

    exportAcks: (postId) =>
      mockCall(() => {
        const subject = requireSubject();
        const post = visiblePost(subject, postId);
        if (!mayPublish(subject, post))
          throw new ForbiddenError('permission_denied', 'post.publish');
        if (!post.ackRequired) throw new ConflictError('engagementDb.errors.ackNotAsked');
        const lists = ackLists(post);
        appendAudit(subject, {
          action: 'post.acks_exported',
          entityType: 'announcement',
          entityId: post.id,
          chapterId: post.chapterId,
          summary: msg('messages.audit.postAcksExported', {
            title: titleWithFallback(post.translations),
          }),
          metadata: { acked: lists.ackedList.length, pending: lists.pendingList.length },
        });
        return { postId, ...lists };
      }),

    pendingAcks: () =>
      mockCall(() => {
        const subject = requireSubject();
        const since = clock.now().getTime() - 60 * DAY_MS;
        return db
          .find(
            'announcements',
            (p) =>
              p.status === 'published' &&
              !!p.ackRequired &&
              !!p.publishedAt &&
              new Date(p.publishedAt).getTime() > since &&
              p.authorId !== subject.userId &&
              !db.get('postAcks', `${p.id}:${subject.userId}`) &&
              canViewAnnouncement(subject, p) &&
              ackAudience(p).includes(subject.userId),
          )
          .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
          .map((p) => ({
            postId: p.id,
            title: {
              en: p.translations.en?.title || p.translations.bg?.title || '',
              bg: p.translations.bg?.title || p.translations.en?.title || '',
            },
            important: !!p.important,
            publishedAt: p.publishedAt ?? '',
          }));
      }),

    getPoll: (target, targetId) =>
      mockCall(() => {
        const subject = requireSubject();
        if (target === 'post') visiblePost(subject, targetId);
        else visibleEvent(subject, targetId);
        const row = targetRow(target, targetId);
        return row ? toPoll(subject, row) : null;
      }),

    savePoll: (target, targetId, input) =>
      mockCall((): Poll => {
        const subject = requireSubject();
        const draft = {
          postId: target === 'post' ? targetId : null,
          eventId: target === 'event' ? targetId : null,
          createdBy: subject.userId,
        };
        const rights = pollRights(subject, draft);
        if (!rights.manage) throw new ForbiddenError('permission_denied');
        const event = target === 'event' ? visibleEvent(subject, targetId) : null;
        const existing = targetRow(target, targetId);
        const hasVotes =
          !!existing && db.find('pollVotes', (v) => v.pollId === existing.id).length > 0;
        if (existing && hasVotes) {
          const closes = new Date(input.closesAt).getTime();
          if (
            Number.isNaN(closes) ||
            closes < new Date(existing.closesAt).getTime() ||
            closes <= clock.now().getTime()
          ) {
            throw new ConflictError('engagementDb.errors.pollLocked');
          }
          const updated = { ...existing, closesAt: new Date(closes).toISOString() };
          db.upsert('polls', updated);
          return toPoll(subject, updated);
        }
        validatePoll(input, event?.startsAt ?? null);
        const row: PollRow = {
          id: existing?.id ?? createId('poll'),
          ...draft,
          createdBy: existing?.createdBy ?? subject.userId,
          question: { bg: input.question.bg.trim(), en: input.question.en.trim() },
          kind: input.kind,
          maxChoices: input.kind === 'multiple' ? input.maxChoices : null,
          results: input.results,
          closesAt: new Date(input.closesAt).toISOString(),
          closedEarlyAt: null,
          createdAt: existing?.createdAt ?? clock.nowIso(),
          options: input.options.map((o) => ({
            id: createId('option'),
            label: { bg: o.label.bg.trim(), en: o.label.en.trim() },
          })),
        };
        db.transaction(() => {
          db.upsert('polls', row);
          if (!existing) {
            appendAudit(subject, {
              action: 'poll.created',
              entityType: target === 'post' ? 'announcement' : 'event',
              entityId: targetId,
              chapterId: event?.chapterId ?? db.get('announcements', targetId)?.chapterId ?? null,
              summary: msg('messages.audit.pollCreated', {
                question: row.question.en || row.question.bg,
              }),
              metadata: { pollId: row.id, kind: row.kind, results: row.results },
            });
          }
        });
        return toPoll(subject, row);
      }),

    closePoll: (pollId) =>
      mockCall((): Poll => {
        const subject = requireSubject();
        const row = db.get('polls', pollId);
        if (!row) throw new NotFoundError('poll', pollId);
        if (!pollRights(subject, row).manage) throw new ForbiddenError('permission_denied');
        if (isClosed(row)) return toPoll(subject, row);
        const updated = { ...row, closedEarlyAt: clock.nowIso() };
        db.transaction(() => {
          db.upsert('polls', updated);
          const targetId = row.postId ?? row.eventId ?? '';
          appendAudit(subject, {
            action: 'poll.closed',
            entityType: row.postId ? 'announcement' : 'event',
            entityId: targetId,
            chapterId:
              (row.postId
                ? db.get('announcements', row.postId)?.chapterId
                : db.get('events', row.eventId ?? '')?.chapterId) ?? null,
            summary: msg('messages.audit.pollClosed', {
              question: row.question.en || row.question.bg,
            }),
            metadata: { pollId: row.id },
          });
        });
        return toPoll(subject, updated);
      }),

    vote: (pollId, optionIds) =>
      mockCall((): Poll => {
        const subject = requireSubject();
        const row = db.get('polls', pollId);
        if (!row) throw new NotFoundError('poll', pollId);
        const rights = pollRights(subject, row);
        if (isClosed(row) || !rights.open)
          throw new ConflictError('engagementDb.errors.pollClosed');
        const ids = [...new Set(optionIds)];
        const known = new Set(row.options.map((o) => o.id));
        if (
          ids.some((id) => !known.has(id)) ||
          (row.kind === 'single' && ids.length > 1) ||
          (row.kind === 'multiple' && row.maxChoices !== null && ids.length > row.maxChoices)
        ) {
          throw new ValidationError({ options: vmsg('engagementDb.errors.pollChoice') });
        }
        db.transaction(() => {
          for (const v of db.find(
            'pollVotes',
            (x) => x.pollId === pollId && x.userId === subject.userId,
          )) {
            if (!ids.includes(v.optionId)) db.remove('pollVotes', v.id);
          }
          for (const optionId of ids) {
            const id = `${pollId}:${optionId}:${subject.userId}`;
            if (!db.get('pollVotes', id)) {
              db.upsert('pollVotes', {
                id,
                pollId,
                optionId,
                userId: subject.userId,
                votedAt: clock.nowIso(),
              });
            }
          }
        });
        return toPoll(subject, row);
      }),

    pushSubscribe: (subscription) =>
      mockCall(() => {
        const subject = requireSubject();
        if (
          !/^https:\/\//.test(subscription.endpoint) ||
          !subscription.p256dh ||
          !subscription.auth
        ) {
          throw new ValidationError({ endpoint: vmsg('engagementDb.errors.pushEndpoint') });
        }
        db.upsert('pushDevices', {
          id: subscription.endpoint,
          userId: subject.userId,
          createdAt: clock.nowIso(),
        });
        return {
          subscribed: true,
          devices: db.find('pushDevices', (d) => d.userId === subject.userId).length,
          // as the Supabase adapter: push_status carries what a parent turned off
          parentOff: null,
        };
      }),

    pushUnsubscribe: (endpoint) =>
      mockCall(() => {
        const subject = requireSubject();
        if (db.get('pushDevices', endpoint)?.userId === subject.userId)
          db.remove('pushDevices', endpoint);
        return {
          subscribed: false,
          devices: db.find('pushDevices', (d) => d.userId === subject.userId).length,
          // as the Supabase adapter: push_status carries what a parent turned off
          parentOff: null,
        };
      }),

    pushStatus: (endpoint) =>
      mockCall(() => {
        const subject = requireSubject();
        return {
          subscribed: !!endpoint && db.get('pushDevices', endpoint)?.userId === subject.userId,
          devices: db.find('pushDevices', (d) => d.userId === subject.userId).length,
          parentOff: minorPushOff(subject.userId),
        };
      }),

    pushTest: () =>
      mockCall(() => {
        const subject = requireSubject();
        // a parent's switch stops the test as well (internal.push_enqueue, 20260101990500)
        if (minorPushBlocked(subject.userId, 'account')) return { queued: 0 };
        return { queued: db.find('pushDevices', (d) => d.userId === subject.userId).length };
      }),
  };
}
