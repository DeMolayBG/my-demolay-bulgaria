import { can } from '@/auth/policy';
import { db, subjectForUserRecord } from '@/data/store';
import type { Invitation, InvitationStatus } from '@/domain';
import { clock } from '@/lib/clock';

/**
 * `internal.invitation_dem_id_optional` (owner 2027-01-02): a staff invitation for a member who is not
 * a parent, from an active inviter holding account.verify at the national level, lets the person sign
 * up without a DeM ID. Read at use time, like the pre-approval.
 */
export function invitationWaivesDemId(invitation: Invitation | undefined): boolean {
  if (
    !invitation ||
    (invitation.kind ?? 'staff') !== 'staff' ||
    invitation.memberType === 'parent'
  ) {
    return false;
  }
  const inviter = subjectForUserRecord(invitation.invitedBy, null, false);
  return (
    !!inviter &&
    inviter.accountStatus === 'active' &&
    can(inviter, 'account.verify', { chapterId: null, level: 'national' })
  );
}

/** Effective status: a pending invitation past its expiry is "expired". */
export function invitationStatus(
  invitation: Invitation,
  now: Date = clock.now(),
): InvitationStatus {
  if (invitation.status === 'pending' && Date.parse(invitation.expiresAt) <= now.getTime()) {
    return 'expired';
  }
  return invitation.status;
}

/** The pending, unexpired invitation behind a link token, if any. */
export function liveInvitation(token: string | null | undefined): Invitation | undefined {
  if (!token) return undefined;
  const invitation = db.find('invitations', (i) => i.token === token)[0];
  return invitation && invitationStatus(invitation) === 'pending' ? invitation : undefined;
}

/** Unguessable link secret (32 hex characters). */
export function newLinkToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
