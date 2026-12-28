import { describe, expect, it } from 'vitest';

import { type ConflictError, ForbiddenError, ValidationError } from '@/data/errors';
import { db } from '@/data/store';
import type { ApplicationSubmitInput } from '@/domain';
import { addDaysIso } from '@/domain/rules/applications';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';

import { auditEntries, notificationsOf, signInAs } from '../testing';
import { DEMO_USER_IDS } from '../seed/demoAccounts';

import { createMockApplicationRepository } from './applicationRepository';

const applications = createMockApplicationRepository();
const today = () => toSofiaDateKey(clock.now());
const guard = { token: 'mock.1', website: '' };
const yearsAgo = (years: number) => addDaysIso(today(), -Math.round(years * 365.25) - 30);

const input = (patch: Partial<ApplicationSubmitInput> = {}): ApplicationSubmitInput => ({
  chapterId: 'ch-1',
  submittedBy: 'parent',
  firstNameEn: 'Boris',
  lastNameEn: 'Formov',
  birthDate: yearsAgo(15),
  email: 'boris.formov@example.org',
  parents: [
    { name: 'Elena Formova', email: 'elena.formova@example.org', phone: '+359 000 000 801' },
  ],
  parentConsent: true,
  privacyAccepted: true,
  beliefAnswer: 'Yes.',
  sponsorNames: ['Pavel Formov'],
  masonicRelatives: [],
  ...patch,
});

const catchError = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );

async function fields(promise: Promise<unknown>) {
  const error = await catchError(promise);
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).fieldErrors;
}

describe('mock applicationRepository: the public form', () => {
  it('lists the active chapters without a sign-in', async () => {
    const chapters = await applications.chapters();
    expect(chapters.map((c) => c.id)).toContain('ch-1');
  });

  it('takes an application, tells the Chairman and answers the reference only', async () => {
    const { reference } = await applications.submit(input(), guard);
    expect(reference).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    const row = db.find('applications', (a) => a.reference === reference)[0];
    expect(row?.status).toBe('submitted');
    expect(row?.restricted?.beliefAnswer).toBe('Yes.');
    expect(
      notificationsOf(DEMO_USER_IDS.chapter_chairman).some((n) => n.link?.entityId === row?.id),
    ).toBe(true);
    expect(auditEntries('application.submitted', row?.id)).toHaveLength(1);
    // a resubmit answers the same reference
    expect((await applications.submit(input(), guard)).reference).toBe(reference);
  });

  it('refuses a filled honeypot', async () => {
    const error = await catchError(applications.submit(input(), { ...guard, website: 'x' }));
    expect((error as ValidationError).formErrorKey).toBe('applyDb.errors.formExpired');
  });

  it('checks the age, the parent of a minor, the belief and the sponsor', async () => {
    expect(
      (await fields(applications.submit(input({ birthDate: yearsAgo(10) }), guard))).birthDate,
    ).toBe('applyDb.errors.age');
    const minor = await fields(
      applications.submit(input({ parents: [], parentConsent: false }), guard),
    );
    expect(minor).toMatchObject({
      parents: 'applyDb.errors.parentRequired',
      parentConsent: 'applyDb.errors.consentRequired',
    });
    const answers = await fields(
      applications.submit(input({ beliefAnswer: ' ', sponsorNames: [] }), guard),
    );
    expect(answers).toMatchObject({
      beliefAnswer: 'applyDb.errors.beliefRequired',
      sponsorNames: 'applyDb.errors.sponsorRequired',
    });
    // an adult needs no parent
    await expect(
      applications.submit(
        input({ birthDate: yearsAgo(19), parents: [], parentConsent: false }),
        guard,
      ),
    ).resolves.toHaveProperty('reference');
  });
});

describe('mock applicationRepository: the review', () => {
  it('lists only the chapters the reader covers', async () => {
    signInAs('chapter_chairman');
    const list = await applications.list();
    expect(list.every((a) => a.chapterId === 'ch-1')).toBe(true);
    expect(list.map((a) => a.id)).toContain('app-ivan');
    signInAs('active_member');
    expect(await catchError(applications.list())).toBeInstanceOf(ForbiddenError);
  });

  it('shows the Chairman the summary and, on request, the full part (owner 2026-12-28)', async () => {
    signInAs('chapter_chairman');
    const detail = await applications.get('app-ivan');
    expect(detail.restricted).toMatchObject({ beliefGiven: true, sponsorNames: ['Petar Testov'] });
    expect(JSON.stringify(detail)).not.toContain('Yes, I do.');
    expect(detail.canReadRestricted).toBe(true);
    const full = await applications.restrictedGet('app-ivan');
    expect(full.beliefAnswer).toBe('Yes, I do.');
    expect(Array.isArray(full.masonicRelatives)).toBe(true);
    signInAs('chapter_secretary');
    expect(await catchError(applications.restrictedGet('app-ivan'))).toBeInstanceOf(ForbiddenError);
    signInAs('sysadmin');
    expect((await applications.restrictedGet('app-ivan')).beliefAnswer).toBe('Yes, I do.');
  });

  it('walks review, the steps in order and ready for ballot', async () => {
    signInAs('chapter_chairman');
    await applications.startReview('app-ivan');
    const error = await catchError(applications.markReady('app-ivan'));
    expect((error as ConflictError).messageKey).toBe('applyDb.errors.stepsMissing');
    expect((await fields(applications.recordStep('app-ivan', 'second_reading', today()))).on).toBe(
      'applyDb.errors.stepOrder',
    );
    await applications.recordStep('app-ivan', 'first_reading', today());
    await applications.recordStep('app-ivan', 'second_reading', today());
    await applications.recordStep('app-ivan', 'interview', today());
    expect((await applications.markReady('app-ivan')).status).toBe('ready_for_ballot');
  });

  it('reads the ballot result from approved minutes and initiates into the registry', async () => {
    signInAs('chapter_chairman');
    const error = await catchError(applications.recordBallot('app-ivan', 'min-ch1-3'));
    expect((error as ConflictError).messageKey).toBe('applyDb.errors.wrongStatus');
    const elected = await applications.recordBallot('app-candidate', 'min-ch1-3');
    expect(elected).toMatchObject({ status: 'elected', ballotResult: 'elected' });
    const { application, personId } = await applications.initiate('app-candidate', today());
    expect(application).toMatchObject({ status: 'initiated', scrubbed: true, email: null });
    const person = db.get('personRecords', personId);
    expect(person).toMatchObject({ source: 'application', demId: null, lastNameEn: 'Two' });
    expect(db.get('personRestricted', personId)?.beliefAnswer).toBe('Yes, I do.');
    expect(db.get('applications', 'app-candidate')?.restricted).toBeNull();
  });

  it('refuses minutes without the candidate', async () => {
    signInAs('chapter_chairman');
    await applications.startReview('app-ivan');
    for (const step of ['first_reading', 'second_reading', 'interview'] as const) {
      await applications.recordStep('app-ivan', step, today());
    }
    await applications.markReady('app-ivan');
    const error = await catchError(applications.recordBallot('app-ivan', 'min-ch1-3'));
    expect((error as ConflictError).messageKey).toBe('applyDb.errors.notInMinutes');
  });

  it('withdraws and scrubs; corrects names but never the birth date', async () => {
    signInAs('chapter_chairman');
    expect((await applications.update('app-ivan', { city: 'Testgrad' })).city).toBe('Testgrad');
    const notEditable = await fields(
      applications.update('app-ivan', { birthDate: '2000-01-01' } as never),
    );
    expect(notEditable.birthDate).toBe('applyDb.errors.notEditable');
    const withdrawn = await applications.withdraw('app-ivan');
    expect(withdrawn).toMatchObject({ status: 'withdrawn', scrubbed: true, parents: [] });
  });

  it('keeps another chapter out of reach', async () => {
    signInAs('chapter_chairman');
    const error = await catchError(applications.startReview('app-ch2'));
    expect((error as ForbiddenError).reason).toBe('scope_not_covered');
  });
});
