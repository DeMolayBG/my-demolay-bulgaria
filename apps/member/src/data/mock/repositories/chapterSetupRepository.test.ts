import { describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError } from '@/data/errors';
import { db } from '@/data/store';

import { auditEntries, notificationsOf, signInAs, signInAsCustom } from '../testing';

import { createMockChapterSetupRepository } from './chapterSetupRepository';

const setup = createMockChapterSetupRepository();

const catchError = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );

const openTerm = (code: string) =>
  db.find('officeTerms', (t) => t.chapterId === 'ch-1' && t.officeCode === code && !t.closedOn)[0];

describe('mock chapterSetupRepository', () => {
  it('lists empty offices and the chapter people, no contact data', async () => {
    signInAs('chapter_chairman');
    const gaps = await setup.gaps('ch-1');
    expect(gaps.vacantOffices).toContain('preceptor_1');
    expect(gaps.vacantOffices).not.toContain('scribe');
    expect(gaps.vacantOffices).not.toContain('sentinel');
    expect(gaps.people.length).toBeGreaterThan(0);
    expect(gaps.canReview).toBe(true);
    expect(JSON.stringify(gaps)).not.toMatch(/@|\+359/);
  });

  it("applies the Chairman's answer at once with basis gap_answer", async () => {
    signInAs('chapter_chairman');
    const [saved] = await setup.answer('ch-1', [
      { kind: 'office_holder', officeCode: 'preceptor_1', answer: 'person', userId: 'u-s05' },
    ]);
    expect(saved?.status).toBe('applied');
    expect(openTerm('preceptor_1')?.basis).toBe('gap_answer');
    expect(auditEntries('chapter_setup.answered', saved!.id)).toHaveLength(1);
    expect(auditEntries('chapter_setup.applied', saved!.id)).toHaveLength(1);
    expect(JSON.stringify(auditEntries('chapter_setup.answered')[0]?.metadata)).not.toMatch(
      /Dimitrov|Димитров/,
    );
  });

  it("keeps an advisor's answer pending for the Chairman; rejecting changes nothing", async () => {
    signInAsCustom({ memberType: 'advisor' });
    const [saved] = await setup.answer('ch-1', [
      { kind: 'office_holder', officeCode: 'preceptor_1', answer: 'person', userId: 'u-s05' },
    ]);
    expect(saved?.status).toBe('pending');
    expect(openTerm('preceptor_1')).toBeUndefined();
    expect(notificationsOf('u-advisor').some((n) => n.link?.entityId === 'ch-1')).toBe(true);
    signInAs('chapter_chairman');
    const gaps = await setup.gaps('ch-1');
    expect(gaps.pending.map((a) => a.id)).toEqual([saved!.id]);
    const rejected = await setup.review(saved!.id, 'reject');
    expect(rejected.status).toBe('rejected');
    expect(openTerm('preceptor_1')).toBeUndefined();
    expect(await catchError(setup.review(saved!.id, 'apply'))).toBeInstanceOf(ConflictError);
  });

  it('applies a pending answer on review', async () => {
    signInAsCustom({ memberType: 'advisor' });
    const [saved] = await setup.answer('ch-1', [
      { kind: 'office_holder', officeCode: 'preceptor_2', answer: 'person', userId: 'u-s05' },
    ]);
    signInAs('chapter_chairman');
    const applied = await setup.review(saved!.id, 'apply');
    expect(applied.status).toBe('applied');
    expect(openTerm('preceptor_2')?.id).toBe(applied.termId);
  });

  it('counts "Ask me later" up to three, and refuses members without the grant', async () => {
    signInAs('chapter_chairman');
    for (let i = 0; i < 4; i += 1) await setup.defer('ch-1');
    expect((await setup.gaps('ch-1')).progress.deferrals).toBe(3);
    signInAs('active_member');
    expect(await catchError(setup.gaps('ch-1'))).toBeInstanceOf(ForbiddenError);
  });
});
