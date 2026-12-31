import type { EnquiryRecord } from '@/data/store';

import { ago, type SeedContext } from './context';

/**
 * Website enquiries (M5.7): the same fictional rows as `supabase/seeds/99_enquiries.sql`
 * (`@example.org` addresses and +359 000 000 xxx phones only).
 */
export function seedEnquiries(ctx: SeedContext): EnquiryRecord[] {
  const base = (
    id: string,
    daysAgo: number,
    patch: Partial<EnquiryRecord> & Pick<EnquiryRecord, 'firstName'>,
  ): EnquiryRecord => ({
    id,
    enquirer: 'parent',
    ageBand: null,
    parentEmail: null,
    parentPhone: null,
    chapterId: 'ch-1',
    lastName: null,
    email: null,
    phone: null,
    message: null,
    locale: 'bg',
    status: 'new',
    answeredAt: null,
    answeredBy: null,
    createdAt: ago(ctx, { days: daysAgo }),
    ...patch,
  });
  return [
    base('enq-ch1-new', 1, {
      enquirer: 'young_man',
      ageBand: '14_17',
      firstName: 'Kamen',
      lastName: 'Primerov',
      email: 'kamen.primerov@example.org',
      message: 'When do you meet?',
      locale: 'en',
    }),
    // a boy of 12 or 13 with his parent's contact
    base('enq-ch1-under14', 4, {
      enquirer: 'young_man',
      ageBand: '12_13',
      parentEmail: 'parent.primerova@example.org',
      parentPhone: '+359 000 000 902',
      firstName: 'Боян',
      phone: '+359 000 000 901',
      message: 'Искам да науча повече.',
    }),
    base('enq-ch1-answered', 20, {
      firstName: 'Ralitsa',
      lastName: 'Primerova',
      email: 'ralitsa.primerova@example.org',
      phone: '+359 000 000 903',
      status: 'answered',
      answeredAt: ago(ctx, { days: 19 }),
      answeredBy: 'u-advisor',
    }),
    base('enq-ch2-new', 2, {
      enquirer: 'organisation',
      chapterId: 'ch-2',
      firstName: 'Vera',
      lastName: 'Primerova',
      email: 'vera.primerova@example.org',
      message: 'We would like to work together.',
      locale: 'en',
    }),
    // no chapter: national only
    base('enq-national-new', 3, {
      enquirer: 'other',
      chapterId: null,
      firstName: 'Stoyan',
      phone: '+359 000 000 905',
    }),
  ];
}
