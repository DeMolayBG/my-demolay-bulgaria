import { can, canVerifyAccount } from '@/auth/policy';
import { DEM_ID_PATTERN } from '@/auth/schemas';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { VerificationRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject, type MemberRecord } from '@/data/store';
import type {
  DemIdPendingRow,
  DemIdSetResult,
  ID,
  SignupRequest,
  Subject,
  VerificationChecks,
  VerificationChildCheck,
  VerificationDecisionResult,
  VerificationRequestView,
} from '@/domain';
import { ageOn, signupAgeProblem } from '@/domain/rules/members';
import { isMinor } from '@/domain/rules/people';
import { verificationDecisionSchema } from '@/domain/schemas';
import { clock } from '@/lib/clock';

import { msg, personRef, validateInput } from '../helpers';
import { activateAccount, childOf, memberWithDemId, registryInactive } from '../services/accounts';
import { invitationStatus } from '../services/invitations';
import { claimStateOfPerson } from '../services/people';

const NATIONAL = { chapterId: null, level: 'national' } as const;

/** "DeM ID pending" (owner 2027-01-02) is for national account.verify holders only. */
function assertNationalVerifier(subject: Subject): void {
  if (!can(subject, 'account.verify', NATIONAL)) {
    throw new ForbiddenError('permission_denied', 'account.verify');
  }
}

/**
 * Verification queue — emulated FastAPI endpoints. Holders of account.verify (national scope:
 * system administrators, Executive Director, National Representative, Secretary and Coordinator)
 * check each pending account against the member list. Automatic checks support the decision:
 * age against member type, a DeM ID already held by someone else, and for parents whether the
 * child's DeM ID belongs to a member. Approving records the DeM ID or the parent link; rejecting
 * deletes the account and its personal data, keeping only the audited decision. A pending member
 * under 18 who is not a parent is refused on approval (`peopleDb.errors.minorNeedsReview`): the
 * review of minors approves the child and the parent together. Rejecting stays here.
 */

/**
 * The child check of a parent (row S5): whether a member holds the child DeM ID and whether the
 * verifier may act over that member's chapter; the person and chapter show only inside the scope.
 * Null for everyone who is not a parent.
 */
function childCheck(
  subject: Subject,
  member: MemberRecord,
  request: SignupRequest,
): VerificationChildCheck | null {
  if (member.memberType !== 'parent') return null;
  const child = childOf(request.childDemId, member.userId);
  if (!child) return { found: false, inVerifierScope: false };
  if (!canVerifyAccount(subject, child)) return { found: true, inVerifierScope: false };
  return {
    found: true,
    inVerifierScope: true,
    personRef: personRef(child.userId),
    chapterId: child.chapterId,
  };
}

function checksFor(
  subject: Subject,
  member: MemberRecord,
  request: SignupRequest,
  now: Date,
): VerificationChecks {
  const holder = request.claimedDemId
    ? memberWithDemId(request.claimedDemId, member.userId)
    : undefined;
  return {
    age: ageOn(member.private.birthDate, now),
    ageProblem: signupAgeProblem(member.memberType, member.private.birthDate, now)?.key ?? null,
    demIdHolder: holder ? personRef(holder.userId) : null,
    child: childCheck(subject, member, request),
    registryInactive: registryInactive(member.userId),
  };
}

function toView(
  subject: Subject,
  member: MemberRecord,
  request: SignupRequest,
  now: Date,
): VerificationRequestView {
  return {
    userId: member.userId,
    displayName: member.displayName,
    memberType: member.memberType,
    chapterId: member.chapterId,
    email: member.private.email,
    phone: member.private.phone,
    birthDate: member.private.birthDate,
    consents: member.private.consents,
    claimedDemId: request.claimedDemId,
    childDemId: request.childDemId,
    submittedAt: request.submittedAt,
    emailVerifiedAt: request.emailVerifiedAt,
    phoneVerifiedAt: request.phoneVerifiedAt,
    invitedBy: request.invitedBy ? personRef(request.invitedBy) : null,
    checks: checksFor(subject, member, request, now),
  };
}

function assertMayVerify(subject: Subject): void {
  if (!can(subject, 'account.verify'))
    throw new ForbiddenError('permission_denied', 'account.verify');
}

/** A pending signup the subject may decide, or NotFoundError (never leaks existence). */
function pendingRequest(
  subject: Subject,
  userId: ID,
): { member: MemberRecord; request: SignupRequest } {
  const request = db.get('signupRequests', userId);
  const member = db.get('members', userId);
  const user = db.get('users', userId);
  if (!request || !member || user?.status !== 'pending' || !canVerifyAccount(subject, member)) {
    throw new NotFoundError('member', userId);
  }
  return { member, request };
}

export function createMockVerificationRepository(): VerificationRepository {
  return {
    list: () =>
      mockCall((): VerificationRequestView[] => {
        const subject = requireSubject();
        assertMayVerify(subject);
        const now = clock.now();
        return db
          .list('signupRequests')
          .map((request) => ({ request, member: db.get('members', request.userId) }))
          .filter(
            (row): row is { request: SignupRequest; member: MemberRecord } =>
              !!row.member &&
              db.get('users', row.request.userId)?.status === 'pending' &&
              canVerifyAccount(subject, row.member),
          )
          .sort((a, b) => a.request.submittedAt.localeCompare(b.request.submittedAt))
          .map(({ member, request }) => toView(subject, member, request, now));
      }),

    decide: (input) =>
      mockCall((): VerificationDecisionResult => {
        const subject = requireSubject();
        assertMayVerify(subject);
        const data = validateInput(verificationDecisionSchema, input);
        const { member, request } = pendingRequest(subject, data.userId);
        const result: VerificationDecisionResult = {
          userId: member.userId,
          decision: data.decision,
          displayName: member.displayName,
        };

        if (data.decision === 'reject') {
          db.transaction(() => {
            db.remove('signupRequests', member.userId);
            db.remove('credentials', member.userId);
            db.remove('members', member.userId);
            db.remove('users', member.userId);
            for (const notification of db.find(
              'notifications',
              (n) => n.userId === member.userId,
            )) {
              db.remove('notifications', notification.id);
            }
            appendAudit(subject, {
              action: 'account.rejected',
              entityType: 'member',
              entityId: member.userId,
              chapterId: member.chapterId,
              summary: msg('messages.audit.accountRejected', {
                name: member.displayName,
                reason: data.reason,
              }),
              metadata: { memberType: member.memberType },
            });
          });
          return result;
        }

        // A member under 18 who is not a parent is approved with a parent, in the review of minors (SQL: PT409).
        if (member.memberType !== 'parent' && isMinor(member.private.birthDate, clock.now())) {
          throw new ConflictError('peopleDb.errors.minorNeedsReview');
        }

        // A parent is approved over the child's chapter as well (row S5).
        if (member.memberType === 'parent') {
          const child = childOf(request.childDemId, member.userId);
          if (child && !canVerifyAccount(subject, child)) {
            throw new ForbiddenError('permission_denied', 'account.verify');
          }
        }
        activateAccount({
          member,
          claimedDemId: request.claimedDemId,
          childDemId: request.childDemId,
          approver: subject,
          approverId: subject.userId,
          via: 'verification',
        });
        return result;
      }),

    listDemIdPending: () =>
      mockCall((): DemIdPendingRow[] => {
        const subject = requireSubject();
        assertNationalVerifier(subject);
        return db
          .find('members', (m) => m.memberType !== 'parent' && !m.demId)
          .flatMap((member): DemIdPendingRow[] => {
            const user = db.get('users', member.userId);
            const status = user?.status;
            if (!user || (status !== 'active' && status !== 'suspended')) {
              return [];
            }
            return [
              {
                userId: member.userId,
                displayName: member.displayName,
                chapterId: member.chapterId,
                memberType: member.memberType as DemIdPendingRow['memberType'],
                status,
                createdAt: user.createdAt,
                viaInvitation:
                  db.find(
                    'invitations',
                    (i) => i.acceptedUserId === member.userId && (i.kind ?? 'staff') === 'staff',
                  ).length > 0,
              },
            ];
          })
          .sort(
            (a, b) => a.createdAt.localeCompare(b.createdAt) || a.userId.localeCompare(b.userId),
          );
      }),

    // member_dem_id_set: the same refusals in the same order; the registry record is linked only when confirmed.
    setDemId: (input) =>
      mockCall((): DemIdSetResult => {
        const subject = requireSubject();
        assertNationalVerifier(subject);
        const demId = input.demId.trim().toUpperCase();
        if (!DEM_ID_PATTERN.test(demId) || demId.length > 20) {
          throw new ValidationError({ demId: 'signup.errors.demIdFormat' });
        }
        const member = db.get('members', input.userId);
        if (!member) throw new NotFoundError('member', input.userId);
        if (member.memberType === 'parent') {
          throw new ValidationError({ demId: 'accounts.errors.demIdParent' });
        }
        if (member.demId) throw new ConflictError('accounts.errors.demIdAlreadySet');
        const accountStatus = db.get('users', member.userId)?.status;
        if (accountStatus !== 'active' && accountStatus !== 'suspended') {
          throw new ConflictError('accounts.errors.demIdNotActive');
        }
        if (
          memberWithDemId(demId, member.userId) ||
          db.find(
            'signupRequests',
            (r) => r.userId !== member.userId && r.claimedDemId?.toUpperCase() === demId,
          ).length > 0
        ) {
          throw new ConflictError('accounts.errors.demIdTaken');
        }
        if (
          db.find(
            'invitations',
            (i) =>
              (i.kind ?? 'staff') !== 'claim' &&
              invitationStatus(i) === 'pending' &&
              i.demId?.toUpperCase() === demId,
          ).length > 0
        ) {
          throw new ConflictError('invitations.errors.alreadyInvited');
        }
        const own = db.find('personRecords', (p) => p.claimedUserId === member.userId)[0];
        const holder = db.find('personRecords', (p) => p.demId?.toUpperCase() === demId)[0];
        const now = clock.nowIso();
        const link = !!holder && holder.id !== own?.id;
        if (holder && link) {
          const state = claimStateOfPerson(holder);
          if (state === 'claimed' || state === 'minor_waiting') {
            throw new ConflictError('accounts.errors.demIdRecordClaimed');
          }
          if (own) throw new ConflictError('accounts.errors.demIdOtherRecord');
          if (!input.linkRecord) throw new ConflictError('accounts.errors.demIdRecordExists');
        }
        // The account's own record holds another ID: a registry correction, not this screen.
        if (!link && own?.demId && own.demId.toUpperCase() !== demId) {
          throw new ConflictError('accounts.errors.demIdOtherRecord');
        }
        let personId: ID | null = own?.id ?? null;
        let linked = false;
        let rekeyed = false;
        db.transaction(() => {
          if (holder && link) {
            for (const invitation of db.find(
              'invitations',
              (i) => i.kind === 'claim' && i.personId === holder.id && i.status === 'pending',
            )) {
              db.upsert('invitations', { ...invitation, status: 'revoked', revokedAt: now });
            }
            db.upsert('personRecords', {
              ...holder,
              claimedUserId: member.userId,
              claimedAt: now,
              claimStep: 'done',
              updatedAt: now,
            });
            personId = holder.id;
            linked = true;
          } else if (own && !own.demId) {
            // keyed by the ID, as SQL does, so a later registry import updates this record
            db.upsert('personRecords', { ...own, demId, importKey: demId, updatedAt: now });
            rekeyed = true;
          }
          // The mock has no registry import, so no manual record is created for an account without one (SQL does).
          db.upsert('members', { ...member, demId });
          if (linked && personId) {
            appendAudit(subject, {
              action: 'person.account_linked',
              entityType: 'person',
              entityId: personId,
              chapterId: member.chapterId,
              summary: msg('peopleDb.audit.accountLinked'),
              metadata: { created: false, via: 'dem_id' },
            });
          }
          appendAudit(subject, {
            action: 'member.dem_id_set',
            entityType: 'member',
            entityId: member.userId,
            chapterId: member.chapterId,
            summary: msg('accounts.audit.demIdSet', { name: member.displayName }),
            metadata: { linkedRecord: linked, createdRecord: false, rekeyedRecord: rekeyed },
          });
        });
        return { userId: member.userId, demId, personId, linked };
      }),
  };
}
