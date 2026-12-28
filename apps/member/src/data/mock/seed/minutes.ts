import type {
  DatabaseCollections,
  MinutesAttendanceRecord,
  MinutesRecord,
} from '@/data/store/schema';
import { STATION_OFFICES } from '@/domain/offices';
import type { MinutesAttendanceStatus } from '@/domain/types/minutes';
import { toSofiaDateKey } from '@/i18n/format';

import type { SeedContext } from './context';
import { at } from './context';

/**
 * Fictional minutes of Sveta Sofia (M2e.3): three approved, one submitted, one draft. The third
 * approved minutes records the appointment of a Treasurer and an Orator and the election of the
 * Master Councilor, so the Offices panel can record them from minutes. The Marshal is absent
 * without an approved excuse at all three approved meetings, so the 317.9 flag shows for the
 * Chairman. Candidate names are invented.
 */

const CHAPTER = 'ch-1';

function dayKey(ctx: SeedContext, daysAgo: number): string {
  return toSofiaDateKey(new Date(ctx.now.getTime() - daysAgo * 24 * 3600 * 1000));
}

function row(
  id: string,
  userId: string,
  status: MinutesAttendanceStatus,
  group: MinutesAttendanceRecord['group'] = 'member',
): MinutesAttendanceRecord {
  return {
    id,
    personId: null,
    userId,
    visitorName: null,
    visitorChapter: null,
    group,
    jurisdiction: group === 'advisor' ? 'Sveta Sofia' : null,
    status,
    excuseApprovedBy: null,
    excuseNote: null,
  };
}

interface Spec {
  key: string;
  daysAgo: number;
  status: MinutesRecord['status'];
  marshal: MinutesAttendanceStatus;
}

const SPECS: readonly Spec[] = [
  { key: '1', daysAgo: 84, status: 'approved', marshal: 'absent' },
  { key: '2', daysAgo: 56, status: 'approved', marshal: 'absent' },
  { key: '3', daysAgo: 28, status: 'approved', marshal: 'excused' },
  { key: '4', daysAgo: 14, status: 'submitted', marshal: 'present' },
  { key: '5', daysAgo: 2, status: 'draft', marshal: 'present' },
];

export function seedMinutes(
  ctx: SeedContext,
  collections: Pick<DatabaseCollections, 'officeTerms' | 'events'>,
): MinutesRecord[] {
  const holders = new Map(
    Object.values(collections.officeTerms)
      .filter((t) => t.chapterId === CHAPTER && t.closedOn === null)
      .map((t) => [t.officeCode, t.userId]),
  );
  const meetings = Object.values(collections.events)
    .filter((e) => e.chapterId === CHAPTER && e.category === 'meeting')
    .map((e) => ({ id: e.id, day: toSofiaDateKey(e.startsAt) }));
  const numbers = new Map<number, number>();
  return SPECS.map((spec): MinutesRecord => {
    const meetingDate = dayKey(ctx, spec.daysAgo);
    const year = Number(meetingDate.slice(0, 4));
    const number = (numbers.get(year) ?? 0) + 1;
    numbers.set(year, number);
    const id = `min-ch1-${spec.key}`;
    const third = spec.key === '3';
    const done = spec.status !== 'draft';
    const createdAt = at(ctx, -spec.daysAgo, '20:30');
    return {
      id,
      chapterId: CHAPTER,
      number,
      year,
      meetingDate,
      place: 'Chapter meeting hall (demo venue)',
      eventId: meetings.find((m) => m.day === meetingDate)?.id ?? null,
      openedInitiatoryAt: '18:30',
      openedDemolayAt: '18:45',
      closedAt: done ? '20:15' : null,
      visitorsWelcomedBy: 'Martin Georgiev',
      agenda: {
        reportBy: 'Viktor Stoyanov',
        messages: third ? 'A letter from the National Secretary about the spring conclave.' : null,
        previousAdopted: true,
        admissionsBy: 'Hristo Dimitrov',
        admissionsNotes: third ? 'Two petitions were read for the first time.' : null,
        electionResult: third ? 'The Master Councilor was re-elected for one year.' : null,
        otherMatters: 'Planning of the next service day.',
        otherDecisions: done ? 'The service day takes place next month.' : null,
        announcements: null,
      },
      money: {
        currency: 'EUR',
        openingBalanceCents: 42000,
        receivedCents: 6000,
        spentCents: 1500,
        balanceCents: 46500,
        balanceOn: meetingDate,
        balanceDiffers: false,
      },
      status: spec.status,
      draftedBy: 'u-officer',
      submittedAt: done ? at(ctx, -spec.daysAgo + 1, '10:00') : null,
      approvedBy: spec.status === 'approved' ? 'u-s01' : null,
      approvedAt: spec.status === 'approved' ? at(ctx, -spec.daysAgo + 3, '19:00') : null,
      returnNote: null,
      resourceId: null,
      stations: STATION_OFFICES.filter((code) => holders.has(code)).map((officeCode) => ({
        officeCode,
        personId: null,
        userId: holders.get(officeCode) ?? null,
      })),
      attendance: [
        row(`${id}-a1`, 'u-advisor', 'present', 'advisor'),
        row(`${id}-a2`, 'u-s01', 'present'),
        row(`${id}-a3`, 'u-member', 'present'),
        row(`${id}-a4`, 'u-officer', 'present'),
        row(`${id}-a5`, 'u-treasurer', 'present'),
        row(`${id}-a6`, 'u-s06', spec.marshal),
        row(`${id}-a7`, 'u-s10', spec.key === '2' ? 'excused' : 'present'),
        {
          ...row(`${id}-a8`, '', 'present', 'visitor'),
          userId: null,
          visitorName: 'Demo Visitor',
          visitorChapter: 'Kapitan Petko Voyvoda',
        },
      ],
      decisions: third
        ? [
            {
              id: `${id}-d1`,
              officeCode: 'treasurer',
              personId: null,
              userId: 'u-s04',
              kind: 'appointed',
            },
            {
              id: `${id}-d2`,
              officeCode: 'orator',
              personId: null,
              userId: 'u-s10',
              kind: 'appointed',
            },
            { id: `${id}-d3`, officeCode: 'mc', personId: null, userId: 'u-s01', kind: 'elected' },
          ]
        : [],
      ballot: third
        ? [
            { id: `${id}-b1`, candidateName: 'Demo Candidate One', reading: 'first', result: null },
            {
              id: `${id}-b2`,
              candidateName: 'Demo Candidate Two',
              reading: 'vote',
              result: 'elected',
            },
          ]
        : [],
      createdAt,
      updatedAt: createdAt,
    };
  });
}
