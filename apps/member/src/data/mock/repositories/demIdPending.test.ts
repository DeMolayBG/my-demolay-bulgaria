import { describe, expect, it } from 'vitest';

import { ForbiddenError, ValidationError, type ConflictError } from '@/data/errors';
import { db } from '@/data/store';
import type { InvitationInput, SignupInput } from '@/domain';
import { bornYearsAgo } from '@/test/birthDate';

import { auditEntries, signInAs } from '../testing';
import { createMockInvitationRepository } from './invitationRepository';
import { createMockSignupRepository } from './signupRepository';
import { createMockVerificationRepository } from './verificationRepository';

/**
 * Owner decision 2027-01-02: a person invited by national staff signs up without a DeM ID, and national
 * staff add the ID later ("DeM ID pending"). Mirrors pgTAP 98_owner_signup_no_dem_id.
 */
const invitations = createMockInvitationRepository();
const signup = createMockSignupRepository();
const verifications = createMockVerificationRepository();

function invite(overrides: Partial<InvitationInput> = {}) {
  return invitations.create({
    email: 'nova.nodem@example.org',
    firstName: 'Nova',
    lastName: 'Nodem',
    memberType: 'active',
    chapterId: 'ch-1',
    demId: null,
    childDemId: null,
    ...overrides,
  });
}

async function acceptWith(token: string, overrides: Partial<SignupInput> = {}) {
  const session = db.getMeta('session');
  db.setMeta('session', null);
  try {
    const ticket = await signup.start({
      memberType: 'active',
      firstName: 'Nova',
      lastName: 'Nodem',
      email: '',
      phone: '+359 888 222 444',
      birthDate: bornYearsAgo(19),
      chapterId: '',
      demId: null,
      childDemId: null,
      password: 'Strong!Pass2026',
      consents: { privacy: true, terms: true, photo: false },
      invitationToken: token,
      ...overrides,
    });
    return await signup.verify({
      signupId: ticket.signupId,
      emailCode: ticket.simulatedEmailCode ?? '',
      phoneCode: ticket.simulatedPhoneCode ?? '',
    });
  } finally {
    db.setMeta('session', session);
  }
}

const userByEmail = (email: string) =>
  db.find('credentials', (c) => c.username === email)[0]?.id ?? '';

describe('sign-up without a DeM ID (owner 2027-01-02)', () => {
  it('lets a national invitation leave the DeM ID empty and says so in the preview', async () => {
    signInAs('national_coordinator');
    const created = await invite();
    const token = created.token ?? '';
    expect((await invitations.preview(token)).demIdOptional).toBe(true);
    await acceptWith(token);
    const userId = userByEmail('nova.nodem@example.org');
    expect(db.get('signupRequests', userId)?.claimedDemId).toBeNull();
  });

  it('keeps the DeM ID required for a chapter secretary’s invitation and for a self-signup', async () => {
    signInAs('chapter_secretary');
    const created = await invite({ email: 'chapter.nodem@example.org' });
    const token = created.token ?? '';
    expect((await invitations.preview(token)).demIdOptional).toBe(false);
    const error = await acceptWith(token).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors.demId).toBe('signup.errors.demIdRequired');

    const self = await acceptWith('', { email: 'self.nodem@example.org', chapterId: 'ch-1' }).catch(
      (e: unknown) => e,
    );
    expect(self).toBeInstanceOf(ValidationError);
  });
});

describe('DeM ID pending (owner 2027-01-02)', () => {
  async function nodemMember(): Promise<string> {
    signInAs('national_coordinator');
    const created = await invite();
    await acceptWith(created.token ?? '');
    const userId = userByEmail('nova.nodem@example.org');
    signInAs('national_coordinator');
    await verifications.decide({ userId, decision: 'approve', reason: '' });
    return userId;
  }

  it('waits for approval: a pending account is neither listed nor given an ID', async () => {
    signInAs('national_coordinator');
    const created = await invite();
    await acceptWith(created.token ?? '');
    const userId = userByEmail('nova.nodem@example.org');
    signInAs('national_coordinator');
    expect((await verifications.listDemIdPending()).some((r) => r.userId === userId)).toBe(false);
    const early = await verifications
      .setDemId({ userId, demId: 'DEM-ND-0001' })
      .catch((e: unknown) => e);
    expect((early as ConflictError).reasonKey).toBe('accounts.errors.demIdNotActive');
  });

  it('is for national verifiers only', async () => {
    signInAs('chapter_secretary');
    expect(await verifications.listDemIdPending().catch((e: unknown) => e)).toBeInstanceOf(
      ForbiddenError,
    );
    expect(
      await verifications
        .setDemId({ userId: 'u-s11', demId: 'DEM-ND-0001' })
        .catch((e: unknown) => e),
    ).toBeInstanceOf(ForbiddenError);
  });

  it('lists the member, adds the ID once (audited) and refuses a taken or malformed ID', async () => {
    const userId = await nodemMember();
    const rows = await verifications.listDemIdPending();
    expect(rows.find((r) => r.userId === userId)).toMatchObject({
      status: 'active',
      viaInvitation: true,
    });
    expect(rows.some((r) => r.memberType === ('parent' as string))).toBe(false);

    const bad = await verifications.setDemId({ userId, demId: 'x' }).catch((e: unknown) => e);
    expect((bad as ValidationError).fieldErrors.demId).toBe('signup.errors.demIdFormat');
    const holder = db.find('members', (m) => !!m.demId && m.memberType !== 'parent')[0];
    const taken = await verifications
      .setDemId({ userId, demId: holder?.demId?.toLowerCase() ?? '' })
      .catch((e: unknown) => e);
    expect((taken as ConflictError).reasonKey).toBe('accounts.errors.demIdTaken');

    expect(await verifications.setDemId({ userId, demId: ' dem-nd-0001 ' })).toMatchObject({
      userId,
      demId: 'DEM-ND-0001',
      linked: false,
    });
    expect(db.get('members', userId)?.demId).toBe('DEM-ND-0001');
    expect(auditEntries('member.dem_id_set').some((e) => e.entityId === userId)).toBe(true);
    expect((await verifications.listDemIdPending()).some((r) => r.userId === userId)).toBe(false);
    const again = await verifications
      .setDemId({ userId, demId: 'DEM-ND-0002' })
      .catch((e: unknown) => e);
    expect((again as ConflictError).reasonKey).toBe('accounts.errors.demIdAlreadySet');
  });

  it('links a registry record that holds the ID only when confirmed', async () => {
    const userId = await nodemMember();
    const record = db.list('personRecords').find((p) => !p.claimedUserId && !!p.demId);
    expect(record).toBeDefined();
    const demId = record?.demId ?? '';
    const asked = await verifications.setDemId({ userId, demId }).catch((e: unknown) => e);
    expect((asked as ConflictError).reasonKey).toBe('accounts.errors.demIdRecordExists');
    expect(db.get('personRecords', record?.id ?? '')?.claimedUserId).toBeNull();

    expect(await verifications.setDemId({ userId, demId, linkRecord: true })).toMatchObject({
      linked: true,
      personId: record?.id,
    });
    expect(db.get('personRecords', record?.id ?? '')).toMatchObject({
      claimedUserId: userId,
      claimStep: 'done',
    });
    expect(auditEntries('person.account_linked')).toHaveLength(1);
  });

  it("keys the account's own record without an ID by the ID, and refuses another ID", async () => {
    const userId = await nodemMember();
    const record = db.list('personRecords').find((p) => !p.claimedUserId);
    expect(record).toBeDefined();
    const id = record?.id ?? '';
    db.upsert('personRecords', {
      ...record!,
      demId: null,
      importKey: 'ledger-row-9004',
      claimedUserId: userId,
    });
    await verifications.setDemId({ userId, demId: 'DEM-ND-0004' });
    expect(db.get('personRecords', id)).toMatchObject({
      demId: 'DEM-ND-0004',
      importKey: 'DEM-ND-0004',
    });

    const other = await nodemMemberAgain();
    db.upsert('personRecords', { ...db.get('personRecords', id)!, claimedUserId: other });
    const refused = await verifications
      .setDemId({ userId: other, demId: 'DEM-ND-0006' })
      .catch((e: unknown) => e);
    expect((refused as ConflictError).reasonKey).toBe('accounts.errors.demIdOtherRecord');
    expect(db.get('members', other)?.demId ?? null).toBeNull();
  });

  async function nodemMemberAgain(): Promise<string> {
    signInAs('national_coordinator');
    const created = await invite({ email: 'nova.again@example.org' });
    await acceptWith(created.token ?? '');
    const userId = userByEmail('nova.again@example.org');
    signInAs('national_coordinator');
    await verifications.decide({ userId, decision: 'approve', reason: '' });
    return userId;
  }
});
