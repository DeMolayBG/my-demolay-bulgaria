import { beforeEach, describe, expect, it } from 'vitest';

import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import { db, requireSubject } from '@/data/store';
import type { ID } from '@/domain';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';

import { setPointsEnabled, subjectOfUser } from '../services/points';
import { auditEntries, notificationsOf, signInAs, signInAsUser } from '../testing';

import { createMockPointsRepository } from './pointsRepository';

const points = createMockPointsRepository();
const CH = 'ch-1';

const catchError = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: unknown) => e,
  );

function day(offset = 0): string {
  return toSofiaDateKey(new Date(clock.now().getTime() + offset * 86_400_000));
}

function holder(office: 'mc' | 'sc' | 'jc' | 'scribe'): ID {
  const term = db.get('officeTerms', `term-${CH}-${office}`);
  if (!term?.userId) throw new Error(`no ${office} term in the seed`);
  return term.userId;
}

/** An active brother of ch-1 who holds none of the four offices. */
function brother(skip: readonly ID[] = []): ID {
  const officers = (['mc', 'sc', 'jc', 'scribe'] as const).map(
    (o) => db.get('officeTerms', `term-${CH}-${o}`)?.userId,
  );
  const m = db
    .find(
      'members',
      (x) =>
        x.chapterId === CH &&
        x.memberType === 'active' &&
        db.get('users', x.userId)?.status === 'active' &&
        !officers.includes(x.userId) &&
        !skip.includes(x.userId) &&
        !db.find('roleAssignments', (ra) => ra.userId === x.userId && ra.endedAt === null).length,
    )
    .sort((a, b) => a.userId.localeCompare(b.userId))[0];
  if (!m) throw new Error('no plain brother in ch-1');
  return m.userId;
}

async function reason(promise: Promise<unknown>) {
  const e = await catchError(promise);
  if (e instanceof ForbiddenError || e instanceof ConflictError || e instanceof ValidationError) {
    return e.messageKey;
  }
  if (e instanceof NotFoundError) return 'notFound';
  return e === null ? 'ok' : e instanceof Error ? e.message : 'unknown';
}

describe('mock pointsRepository', () => {
  beforeEach(() => {
    setPointsEnabled(true);
  });

  it('refuses every call but the status while the feature is off', async () => {
    setPointsEnabled(false);
    signInAs('active_member');
    expect(await points.status()).toEqual({ enabled: false });
    expect(await reason(points.chapterTable(CH))).toBe('pointsDb.errors.disabled');
  });

  it("answers the caller's own role without refusing a plain brother", async () => {
    signInAsUser(brother());
    expect(await points.myRole(CH)).toEqual({
      chapterId: CH,
      capacities: [],
      isChairman: false,
      isSysadmin: false,
    });
    expect(await reason(points.console(CH))).toBe('pointsDb.errors.notOfficer');
    signInAsUser(holder('mc'));
    expect((await points.myRole(CH)).capacities).toEqual(['mc']);
    signInAs('chapter_chairman');
    expect((await points.myRole(CH)).isChairman).toBe(true);
    expect(await reason(points.myRole('no-such-chapter'))).toBe('notFound');
    setPointsEnabled(false);
    expect(await reason(points.myRole(CH))).toBe('pointsDb.errors.disabled');
  });

  it('lets only a sysadmin switch it on, audited', async () => {
    setPointsEnabled(false);
    signInAs('chapter_secretary');
    expect(await reason(points.setEnabled(true))).toBe('common.errors.forbidden');
    signInAs('sysadmin');
    expect(await points.setEnabled(true)).toEqual({ enabled: true });
    expect(auditEntries('setting.changed', 'points_enabled')).toHaveLength(1);
  });

  it('scores nothing from before it was turned on, only sheets recorded since', async () => {
    signInAs('active_member');
    expect((await points.chapterTable(CH)).chapterTotal).toBe(0);
    const b = brother();
    const seed = db.find(
      'events',
      (x) => x.chapterId === CH && x.status === 'published' && x.category === 'social',
    )[0];
    if (!seed) throw new Error('no social event of ch-1 in the seed');
    // A social evening yesterday, inside the MC's term.
    const yesterday = new Date(clock.now().getTime() - 86_400_000).toISOString();
    const e = { ...seed, id: 'ev-points-social', startsAt: yesterday, endsAt: yesterday };
    db.upsert('events', e);
    db.upsert('attendance', {
      id: `att-points-${e.id}`,
      eventId: e.id,
      userId: b,
      status: 'present',
      recordedBy: holder('scribe'),
      recordedAt: clock.nowIso(),
    });
    const row = (await points.chapterTable(CH)).rows.find((r) => r.subjectId === subjectOfUser(b));
    expect(row?.total ?? 0).toBeGreaterThan(0);
  });

  it('records for one of the four, never for himself, once per brother, activity and date', async () => {
    const b = brother();
    signInAsUser(holder('scribe'));
    const e = await points.record({
      subjectId: subjectOfUser(b),
      categoryCode: 'logistics',
      activityDate: day(-1),
      reason: 'Set up the hall',
    });
    expect(e.points).toBe(10);
    expect(e.giverCapacity).toBe('scribe');
    expect(
      await reason(
        points.record({
          subjectId: subjectOfUser(b),
          categoryCode: 'logistics',
          activityDate: day(-1),
          reason: 'Set up the hall',
        }),
      ),
    ).toBe('pointsDb.errors.alreadyRecorded');
    expect(
      await reason(
        points.record({
          subjectId: subjectOfUser(holder('scribe')),
          categoryCode: 'logistics',
          activityDate: day(-1),
          reason: 'Set up the hall',
        }),
      ),
    ).toBe('pointsDb.errors.selfAction');
    expect(
      await reason(
        points.record({
          subjectId: subjectOfUser(b),
          categoryCode: 'project',
          activityDate: day(2),
          reason: 'Set up the hall',
        }),
      ),
    ).toBe('pointsDb.errors.futureDate');
    expect(auditEntries('points.recorded')).toHaveLength(1);
    expect(
      notificationsOf(b).some(
        (n) => n.title.kind === 'key' && n.title.key === 'pointsDb.notifications.awarded.title',
      ),
    ).toBe(true);
  });

  it('refuses a plain member and the Chairman as recorders', async () => {
    const b = brother();
    signInAs('active_member');
    expect(
      await reason(
        points.record({
          subjectId: subjectOfUser(b),
          categoryCode: 'logistics',
          activityDate: day(-1),
          reason: 'Set up the hall',
        }),
      ),
    ).toBe('pointsDb.errors.notOfficer');
    signInAs('chapter_chairman');
    expect(
      await reason(
        points.record({
          subjectId: subjectOfUser(b),
          categoryCode: 'logistics',
          activityDate: day(-1),
          reason: 'Set up the hall',
        }),
      ),
    ).toBe('pointsDb.errors.notOfficer');
  });

  it('lets the MC alone award 1 to 30 at his discretion', async () => {
    const b = brother();
    signInAsUser(holder('sc'));
    expect(
      await reason(
        points.awardDiscretion({
          subjectId: subjectOfUser(b),
          points: 10,
          activityDate: day(-1),
          reason: 'Helped a brother',
        }),
      ),
    ).toBe('pointsDb.errors.notMc');
    signInAsUser(holder('mc'));
    expect(
      await reason(
        points.awardDiscretion({
          subjectId: subjectOfUser(b),
          points: 31,
          activityDate: day(-1),
          reason: 'Helped a brother',
        }),
      ),
    ).toBe('pointsDb.errors.outOfRange');
    const e = await points.awardDiscretion({
      subjectId: subjectOfUser(b),
      points: 30,
      activityDate: day(-1),
      reason: 'Helped a brother',
    });
    expect(e).toMatchObject({
      points: 30,
      multiplier: 1,
      source: 'discretion',
      giverCapacity: 'mc',
    });
  });

  it('shows every brother of the chapter every brother, reasons included, ordered by name', async () => {
    const b = brother();
    signInAs('active_member');
    const before =
      (await points.chapterTable(CH)).rows.find((r) => r.subjectId === subjectOfUser(b))?.total ??
      0;
    signInAsUser(holder('scribe'));
    await points.record({
      subjectId: subjectOfUser(b),
      categoryCode: 'project',
      activityDate: day(-1),
      reason: 'Wrote the plan for the drive',
    });
    signInAs('active_member');
    const table = await points.chapterTable(CH);
    const names = table.rows.map((r) => r.displayName.bg);
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y, 'bg')));
    expect(table.rows.find((r) => r.subjectId === subjectOfUser(b))?.total).toBe(before + 25);
    const page = await points.person(subjectOfUser(b));
    expect(page.entries[0]?.reason).toBe('Wrote the plan for the drive');
  });

  it('needs all four for an exceptional credit, and one reject ends it', async () => {
    const b = brother();
    signInAs('active_member');
    const before = (await points.person(subjectOfUser(b))).total;
    signInAsUser(holder('sc'));
    const p = await points.propose({
      subjectId: subjectOfUser(b),
      points: 40,
      activityDate: day(-1),
      reason: 'Led the charity drive',
    });
    expect(p.state).toBe('open');
    expect(p.seats.find((s) => s.seat === 'sc')?.vote?.vote).toBe('approve');
    for (const o of ['mc', 'scribe'] as const) {
      signInAsUser(holder(o));
      expect((await points.vote(p.id, 'approve')).state).toBe('open');
    }
    signInAsUser(holder('jc'));
    expect((await points.vote(p.id, 'approve')).state).toBe('approved');
    signInAs('active_member');
    expect((await points.person(subjectOfUser(b))).total).toBe(before + 40);

    const c = brother([b]);
    signInAsUser(holder('mc'));
    const q = await points.propose({
      subjectId: subjectOfUser(c),
      points: 20,
      activityDate: day(-1),
      reason: 'Led the charity drive',
    });
    signInAsUser(holder('jc'));
    expect((await points.vote(q.id, 'reject')).state).toBe('rejected');
  });

  it('lets the Chairman stand in for a concerned officer', async () => {
    signInAsUser(holder('mc'));
    const p = await points.propose({
      subjectId: subjectOfUser(holder('jc')),
      points: 15,
      activityDate: day(-1),
      reason: 'Ran the rehearsals',
    });
    signInAsUser(holder('jc'));
    expect(await reason(points.vote(p.id, 'approve'))).toBe('pointsDb.errors.selfAction');
    for (const o of ['sc', 'scribe'] as const) {
      signInAsUser(holder(o));
      await points.vote(p.id, 'approve');
    }
    signInAs('chapter_chairman');
    const done = await points.vote(p.id, 'approve');
    expect(done.state).toBe('approved');
    expect(done.seats.find((s) => s.seat === 'jc')?.standIn).toBe('chairman');
  });

  it('closes months in order, then refuses a manual row there', async () => {
    const b = brother();
    signInAsUser(holder('mc'));
    const con = await points.console(CH);
    const open = con.months.filter((m) => m.state === 'open');
    const first = open[0];
    if (!first || open.length < 2) return;
    const second = open[1];
    if (second && second.month < day().slice(0, 7) + '-01') {
      expect(await reason(points.closeMonth(CH, second.month))).toBe('pointsDb.errors.notClosable');
    }
    await points.closeMonth(CH, first.month);
    const start = con.term?.startsOn ?? first.month;
    const inMonth = start > first.month ? start : first.month;
    signInAsUser(holder('scribe'));
    expect(
      await reason(
        points.record({
          subjectId: subjectOfUser(b),
          categoryCode: 'logistics',
          activityDate: inMonth,
          reason: 'Set up the hall',
        }),
      ),
    ).toBe('pointsDb.errors.monthClosed');
  });

  it('keeps the inactive list for officers', async () => {
    signInAs('active_member');
    expect(await reason(points.inactive(CH))).toBe('pointsDb.errors.notOfficer');
    signInAs('chapter_chairman');
    expect(Array.isArray(await points.inactive(CH))).toBe(true);
  });

  it('lets only the MC plan the week, and scores done ÷ planned', async () => {
    const monday = (() => {
      const d = new Date(`${day()}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    })();
    signInAsUser(holder('sc'));
    expect(await reason(points.setWeekPlan(CH, monday, []))).toBe('pointsDb.errors.notMc');
    signInAsUser(holder('mc'));
    const plan = await points.setWeekPlan(CH, monday, [
      { id: 'a', text: 'Call two brothers', done: true },
      { id: 'b', text: 'Book the hall', done: false },
    ]);
    expect(plan.score).toBe(0.5);
    expect(requireSubject().userId).toBe(holder('mc'));
  });
});
