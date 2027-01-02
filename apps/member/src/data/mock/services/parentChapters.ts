import { db } from '@/data/store';
import type { ID } from '@/domain';

/**
 * A parent's chapter follows their linked child (owner decision 2027-01-02; SQL: internal.parent_chapters and
 * internal.parent_chapter_follow, 20260101986110). `linkedMemberIds` is kept in link order, so its first entry is the
 * first link.
 */

type MemberLike = { userId: ID; memberType: string | null; chapterId: ID; linkedMemberIds: ID[] };

function linkedChildren(parent: MemberLike) {
  return parent.linkedMemberIds
    .map((id) => db.get('members', id))
    .filter(
      (child): child is NonNullable<typeof child> =>
        child !== undefined && child.memberType !== 'parent',
    );
}

/** The chapters of the parent's active linked children, in link order, without repeats. */
export function parentChapterIds(parent: MemberLike): ID[] {
  const chapters = linkedChildren(parent)
    .filter((child) => db.get('users', child.userId)?.status === 'active')
    .map((child) => child.chapterId);
  return [...new Set(chapters)];
}

/**
 * The chapters a person answers the chapter questionnaire for: a parent's children's chapters (the own chapter
 * when no active child is linked); anyone else's own chapter.
 */
export function questionnaireChapterIds(member: MemberLike): ID[] {
  if (member.memberType === 'parent') {
    const chapters = parentChapterIds(member);
    if (chapters.length > 0) return chapters;
  }
  return member.chapterId ? [member.chapterId] : [];
}

/** The chapter a parent's own record follows: the first linked child's (an active one first), else unchanged. */
export function followedChapterId(parent: MemberLike): ID {
  if (parent.memberType !== 'parent') return parent.chapterId;
  const children = linkedChildren(parent);
  const first =
    children.find((child) => db.get('users', child.userId)?.status === 'active') ?? children[0];
  return first?.chapterId ?? parent.chapterId;
}

/**
 * A parent's chapter at sign-up: the chapter of the child with this DeM ID (a member account first, then a person
 * record) in an active chapter; `null` when the DeM ID is unknown, so the form's chapter stays (owner 2027-01-02;
 * SQL: public.signup_start, 20260101986130). Nothing about the child is reported to the caller.
 */
export function childChapterForSignup(childDemId: string | null): ID | null {
  if (!childDemId) return null;
  const wanted = childDemId.trim().toUpperCase();
  const activeChapter = (id: ID | null | undefined): id is ID =>
    !!id && db.get('chapters', id)?.status === 'active';
  const accounts = db
    .find(
      'members',
      (m) =>
        m.memberType !== 'parent' &&
        m.demId?.toUpperCase() === wanted &&
        ['active', 'pending'].includes(db.get('users', m.userId)?.status ?? '') &&
        activeChapter(m.chapterId),
    )
    .sort(
      (a, b) =>
        Number(db.get('users', b.userId)?.status === 'active') -
          Number(db.get('users', a.userId)?.status === 'active') ||
        a.userId.localeCompare(b.userId),
    );
  if (accounts[0]) return accounts[0].chapterId;
  const record = db
    .find('personRecords', (r) => r.demId?.toUpperCase() === wanted && activeChapter(r.chapterId))
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  return record?.chapterId ?? null;
}
