import { toCsv } from '@/domain/rules/csvWrite';
import type { AckPerson, PostAckExport } from '@/domain';

export interface AckCsvLabels {
  headers: { name: string; chapter: string; status: string; confirmedAt: string };
  confirmed: string;
  notYet: string;
  name: (person: AckPerson) => string;
  chapter: (person: AckPerson) => string;
  when: (value: string) => string;
}

/** The read-confirmation export: confirmed readers first, then those not yet (formula-safe by `toCsv`). */
export function ackCsv(result: PostAckExport, labels: AckCsvLabels): string {
  const row = (person: AckPerson) => [
    labels.name(person),
    labels.chapter(person),
    person.ackedAt ? labels.confirmed : labels.notYet,
    person.ackedAt ? labels.when(person.ackedAt) : '',
  ];
  return toCsv([
    [
      labels.headers.name,
      labels.headers.chapter,
      labels.headers.status,
      labels.headers.confirmedAt,
    ],
    ...result.ackedList.map(row),
    ...result.pendingList.map(row),
  ]);
}
