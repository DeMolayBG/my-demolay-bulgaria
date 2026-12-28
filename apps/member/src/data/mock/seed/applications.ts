import type { ApplicationRecord } from '@/data/store';
import type { ApplicationRestricted } from '@/domain';

import { ago, birthDate, dateAgo, type SeedContext } from './context';

/**
 * Membership applications (M2h.10): fictional applicants only (`@example.org`). "Demo Candidate
 * Two" waits for the ballot that the approved minutes `min-ch1-3` record as elected.
 */
const restricted = (sponsor: string): ApplicationRestricted => ({
  beliefAnswer: 'Yes, I do.',
  sponsorNames: [sponsor],
  sponsorLodge: null,
  sponsorLodgeTown: null,
  parent1Status: 'neither',
  parent2Status: null,
  masonicRelatives: [],
});

export function seedApplications(ctx: SeedContext): ApplicationRecord[] {
  const base = (
    id: string,
    reference: string,
    daysAgo: number,
    patch: Partial<ApplicationRecord>,
  ): ApplicationRecord => ({
    id,
    reference,
    chapterId: 'ch-1',
    status: 'submitted',
    submittedBy: 'parent',
    firstNameEn: null,
    middleNameEn: null,
    lastNameEn: null,
    firstNameBg: null,
    lastNameBg: null,
    birthDate: null,
    email: null,
    phone: null,
    addressLine: null,
    city: 'Exampleville',
    postalCode: null,
    schoolName: null,
    schoolGrade: null,
    interests: null,
    howHeard: null,
    parent1Name: null,
    parent1Relation: null,
    parent1Email: null,
    parent1Phone: null,
    parent2Name: null,
    parent2Relation: null,
    parent2Email: null,
    parent2Phone: null,
    parentConsent: true,
    firstReadingOn: null,
    secondReadingOn: null,
    interviewOn: null,
    ballotMinutesId: null,
    ballotResult: null,
    decidedBy: null,
    decidedAt: null,
    initiatedOn: null,
    personId: null,
    purgeAfter: null,
    restricted: null,
    createdAt: ago(ctx, { days: daysAgo }),
    updatedAt: ago(ctx, { days: daysAgo }),
    ...patch,
  });
  const minor = (first: string, last: string, firstBg: string, lastBg: string, age: number) => ({
    firstNameEn: first,
    lastNameEn: last,
    firstNameBg: firstBg,
    lastNameBg: lastBg,
    birthDate: birthDate(ctx, age, 40),
    email: `${first.toLowerCase()}.${last.toLowerCase()}@example.org`,
    phone: '+359 000 000 701',
    schoolName: 'Example School No. 1',
    schoolGrade: '9',
    interests: 'Hiking and chess.',
    howHeard: 'A friend in the chapter.',
    parent1Name: `Maria ${last}`,
    parent1Relation: 'Mother',
    parent1Email: `maria.${last.toLowerCase()}@example.org`,
    parent1Phone: '+359 000 000 702',
  });
  return [
    base('app-ivan', 'K7MQ2XRA', 3, {
      ...minor('Ivan', 'Testov', 'Иван', 'Тестов', 15),
      restricted: restricted('Petar Testov'),
    }),
    base('app-georgi', 'P4TN8WCE', 20, {
      ...minor('Georgi', 'Primerov', 'Георги', 'Примеров', 16),
      status: 'in_review',
      firstReadingOn: dateAgo(ctx, 14),
      restricted: restricted('Stoyan Primerov'),
    }),
    base('app-candidate', 'D2CX5HJV', 60, {
      ...minor('Demo Candidate', 'Two', 'Демо', 'Кандидат', 17),
      email: 'demo.candidate.two@example.org',
      status: 'ready_for_ballot',
      firstReadingOn: dateAgo(ctx, 56),
      secondReadingOn: dateAgo(ctx, 42),
      interviewOn: dateAgo(ctx, 35),
      restricted: restricted('Nikola Demov'),
    }),
    base('app-withdrawn', 'W9RB3LTF', 90, {
      status: 'withdrawn',
      parentConsent: false,
      city: null,
      decidedAt: ago(ctx, { days: 80 }),
      purgeAfter: dateAgo(ctx, -285),
    }),
    base('app-ch2', 'B6YF4NUP', 5, {
      ...minor('Asen', 'Probov', 'Асен', 'Пробов', 14),
      chapterId: 'ch-2',
      restricted: restricted('Kiril Probov'),
    }),
  ];
}
