import { MEMBER_TYPES, type MemberType, type Permission, type PermissionGrant } from '@/domain';

export { MEMBER_TYPES, type MemberType };

/**
 * Member type governs what a person SEES (docs/ROLES-AND-PERMISSIONS.md §2). These base grants
 * apply to everyone of the type, with or without roles; chapter-level grants resolve to the
 * person's home chapter. A person with no role reads everything and publishes nothing (§5).
 */

const READ: Permission[] = ['feed.read', 'event.read', 'resource.read', 'ritual.read'];

/**
 * Parents read everything members read except ritual material (owner, 2026-12-28, docs/DECISIONS.md):
 * books, general information and all-members items, never the Rituals category.
 */
const PARENT_READ: Permission[] = READ.filter((permission) => permission !== 'ritual.read');

const PERSONAL: PermissionGrant[] = [
  { permission: 'member.profile.read', scope: 'self' },
  { permission: 'member.profile.update', scope: 'self' },
  { permission: 'notification.read', scope: 'self' },
  { permission: 'helpdesk.create', scope: 'self' },
  // M2h: private messages and group chats (chat.use) and comments on posts (comment.create).
  { permission: 'chat.use', scope: 'self' },
  { permission: 'comment.create', scope: 'self' },
];

/** Active members, seniors and advisors: read everything, use the directory, RSVP, pay own dues. */
const MEMBER_BASE: PermissionGrant[] = [
  ...READ.map((permission): PermissionGrant => ({ permission, scope: 'chapter' })),
  { permission: 'chapter.read', scope: 'chapter' },
  { permission: 'event.rsvp', scope: 'self' },
  { permission: 'payment.pay', scope: 'self' },
  ...PERSONAL,
];

/**
 * Parents: feed, calendar, documents and library, never rituals (owner, 2026-12-28); payments for
 * their linked children. Never the directory. Posting only through submit-for-approval (M2i.6,
 * `FEED_POST_GRANTS`).
 */
const PARENT_BASE: PermissionGrant[] = [
  ...PARENT_READ.map((permission): PermissionGrant => ({ permission, scope: 'chapter' })),
  { permission: 'payment.pay', scope: 'self', linked: true },
  ...PERSONAL,
];

/**
 * Open calendar (M2i): active members and advisors add events to the own chapter's calendar
 * (`event.add`, home chapter). Seniors only through an office; parents never.
 */
const ADD_EVENT_GRANT: PermissionGrant = { permission: 'event.add', scope: 'chapter' };

/**
 * Open feed (M2i.6, owner 2026-12-22, Q15): every member type may write a post for the own chapter
 * (a parent's chapter is the linked child's). Never publish or approve: the post goes through
 * submit-for-approval like any other non-publisher's (DECISIONS D1).
 */
const FEED_POST_GRANTS: PermissionGrant[] = (
  ['post.create', 'post.update', 'post.submit'] as const
).map((permission): PermissionGrant => ({ permission, scope: 'chapter' }));

/**
 * Library submissions and the parents section (M2g, Decisions 7, 11 and 18): every member type may
 * submit to the library (always pending; a parent only into the parents section, which SQL enforces)
 * and read the parents' feed and library. Only parents post to the parents' feed.
 *
 * Chapter governance (M2e, owner 2026-12-22): every member of the chapter reads its approved minutes
 * and the ballot details; parents do not. Advisors linked to a chapter answer the "About your
 * chapter" questions (their answers wait for the Chairman's review).
 */
const SUBMIT_GRANT: PermissionGrant = { permission: 'resource.submit', scope: 'chapter' };
const PARENTS_READ_GRANT: PermissionGrant = { permission: 'parents.read', scope: 'chapter' };
const PARENTS_POST_GRANT: PermissionGrant = { permission: 'parents.post', scope: 'chapter' };
const MINUTES_GRANTS: PermissionGrant[] = (['minutes.read', 'minutes.ballot.read'] as const).map(
  (permission): PermissionGrant => ({ permission, scope: 'chapter' }),
);
/**
 * Brothers' points (M2k, owner 2026-12-28): scoring is open, so every member of the chapter (active,
 * senior, advisor) reads the chapter's points and how they were earned. Parents get no grant: they
 * read their linked child's page through the link, which SQL checks.
 */
const POINTS_READ_GRANT: PermissionGrant = { permission: 'points.read', scope: 'chapter' };
const SETUP_ANSWER_GRANT: PermissionGrant = {
  permission: 'chapter.setup.answer',
  scope: 'chapter',
};

export const MEMBER_TYPE_GRANTS: Record<MemberType, PermissionGrant[]> = {
  active: [
    ...MEMBER_BASE,
    ADD_EVENT_GRANT,
    ...FEED_POST_GRANTS,
    ...MINUTES_GRANTS,
    SUBMIT_GRANT,
    PARENTS_READ_GRANT,
    POINTS_READ_GRANT,
  ],
  senior: [
    ...MEMBER_BASE,
    ...FEED_POST_GRANTS,
    ...MINUTES_GRANTS,
    SUBMIT_GRANT,
    PARENTS_READ_GRANT,
    POINTS_READ_GRANT,
  ],
  advisor: [
    ...MEMBER_BASE,
    ADD_EVENT_GRANT,
    ...FEED_POST_GRANTS,
    ...MINUTES_GRANTS,
    SETUP_ANSWER_GRANT,
    SUBMIT_GRANT,
    PARENTS_READ_GRANT,
    POINTS_READ_GRANT,
  ],
  parent: [
    ...PARENT_BASE,
    ...FEED_POST_GRANTS,
    SUBMIT_GRANT,
    PARENTS_READ_GRANT,
    PARENTS_POST_GRANT,
  ],
};

export function isMemberType(value: unknown): value is MemberType {
  return typeof value === 'string' && (MEMBER_TYPES as readonly string[]).includes(value);
}

/** Member types that carry a DeMolay International member id. */
export function requiresDemId(memberType: MemberType): boolean {
  return memberType !== 'parent';
}
