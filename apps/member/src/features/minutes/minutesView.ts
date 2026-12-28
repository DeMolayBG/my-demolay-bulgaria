import type { ID } from '@/domain';
import { STATION_OFFICES } from '@/domain/offices';
import type {
  Minutes,
  MinutesAttendanceRow,
  MinutesAttendanceStatus,
  MinutesInput,
} from '@/domain/types/minutes';
import type { ChapterOfficers } from '@/domain/types/offices';

/**
 * View helpers of the minutes screens (M2e.3, M2e.4). The drafting rule here is the client copy,
 * for display only: `save_minutes` re-checks it.
 */

/**
 * May the user draft for the chapter: `minutes.draft` there (the Scribe), or, while the chapter
 * has no Scribe, an open MC, SC or JC term of the user's own (owner answer 2 of 2026-12-24).
 */
export function mayDraft(
  canDraftByGrant: boolean,
  userId: ID | null | undefined,
  officers: ChapterOfficers | undefined,
): boolean {
  if (canDraftByGrant) return true;
  if (!officers || !userId) return false;
  const slot = (code: string) => officers.slots.find((s) => s.officeCode === code)?.term ?? null;
  if (slot('scribe')) return false;
  return ['mc', 'sc', 'jc'].some((code) => slot(code)?.holder.userId === userId);
}

/**
 * May the user approve or return submitted minutes (`internal.minutes_may_approve`): never the
 * drafter; a system-level approver; the MC; the Chairman only when the MC drafted them or the MC
 * seat is vacant. The server decides; this only hides buttons that would be refused.
 */
export function mayApprove(
  canApproveByGrant: boolean,
  systemApprover: boolean,
  userId: ID | null | undefined,
  draftedBy: ID | null | undefined,
  officers: ChapterOfficers | undefined,
): boolean {
  if (!canApproveByGrant || !userId || userId === draftedBy) return false;
  if (systemApprover) return true;
  if (!officers) return false;
  const holder = (code: string) =>
    officers.slots.find((s) => s.officeCode === code)?.term?.holder.userId ?? null;
  const mc = holder('mc');
  if (mc === userId) return true;
  return holder('chairman') === userId && (mc === null || mc === draftedBy);
}

/** A blank draft: today's date and the stations filled from the recorded officers. */
export function blankMinutes(today: string, officers: ChapterOfficers | undefined): MinutesInput {
  return {
    meetingDate: today,
    place: '',
    eventId: null,
    openedInitiatoryAt: null,
    openedDemolayAt: null,
    closedAt: null,
    visitorsWelcomedBy: null,
    agenda: { previousAdopted: true },
    money: {
      currency: 'EUR',
      openingBalanceCents: null,
      receivedCents: null,
      spentCents: null,
      balanceCents: null,
      balanceOn: null,
      balanceDiffers: false,
    },
    stations: STATION_OFFICES.map((officeCode) => {
      const term = officers?.slots.find((s) => s.officeCode === officeCode)?.term ?? null;
      return {
        officeCode,
        personId: term?.holder.personId ?? null,
        userId: term?.holder.userId ?? null,
      };
    }),
    attendance: [],
    decisions: [],
    ballot: [],
  };
}

/** The editor's input from saved minutes. */
export function minutesToInput(m: Minutes): MinutesInput {
  return {
    number: m.number,
    year: m.year,
    meetingDate: m.meetingDate,
    place: m.place ?? '',
    eventId: m.eventId,
    openedInitiatoryAt: m.openedInitiatoryAt,
    openedDemolayAt: m.openedDemolayAt,
    closedAt: m.closedAt,
    visitorsWelcomedBy: m.visitorsWelcomedBy,
    agenda: { ...m.agenda },
    money: { ...m.money, balanceDiffers: m.money.balanceDiffers ?? false },
    stations: STATION_OFFICES.map((officeCode) => {
      const s = m.stations.find((x) => x.officeCode === officeCode);
      return {
        officeCode,
        personId: s?.person?.personId ?? null,
        userId: s?.person?.userId ?? null,
      };
    }),
    attendance: m.attendance.map((a): MinutesAttendanceRow => ({
      id: a.id,
      personId: a.person?.personId ?? null,
      userId: a.person?.userId ?? null,
      group: a.group,
      status: a.status,
      visitor: a.visitor,
      jurisdiction: a.jurisdiction,
      displayName: a.person?.displayName,
      excuseApproved: a.excuseApproved,
    })),
    decisions: m.decisions
      .filter((d) => d.person)
      .map((d) => ({
        officeCode: d.officeCode,
        kind: d.kind,
        personId: d.person!.personId,
        userId: d.person!.userId,
      })),
    ballot: (m.ballot ?? []).map((b) => ({
      candidateName: b.candidateName,
      reading: b.reading,
      result: b.result,
    })),
  };
}

/** Counts for item 1 of the agenda (read-only, from the attendance list). */
export function attendanceCounts(rows: ReadonlyArray<{ status: MinutesAttendanceStatus }>) {
  const of = (status: MinutesAttendanceStatus) => rows.filter((r) => r.status === status).length;
  return { present: of('present'), excused: of('excused'), absent: of('absent') };
}

/** Euro cents from a text field ("12.50" or "12,50"); null when empty or not a number. */
export function centsFrom(value: string): number | null {
  const text = value.trim().replace(',', '.');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function centsText(cents: number | null): string {
  return cents === null ? '' : (cents / 100).toFixed(2);
}

/** Opening plus received minus spent, when all three are known. */
export function expectedBalance(m: MinutesInput['money']): number | null {
  if (m.openingBalanceCents === null || m.receivedCents === null || m.spentCents === null) {
    return null;
  }
  return m.openingBalanceCents + m.receivedCents - m.spentCents;
}

/** A person key for selects: `p:<personId>` or `u:<userId>`. */
export function keyOf(person: { personId: ID | null; userId: ID | null }): string {
  return person.personId ? `p:${person.personId}` : person.userId ? `u:${person.userId}` : '';
}

export function fromKey(key: string): { personId: ID | null; userId: ID | null } {
  if (key.startsWith('p:')) return { personId: key.slice(2), userId: null };
  if (key.startsWith('u:')) return { personId: null, userId: key.slice(2) };
  return { personId: null, userId: null };
}
