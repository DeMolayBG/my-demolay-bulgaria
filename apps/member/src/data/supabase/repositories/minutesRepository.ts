import {
  absenceFlagsSchema,
  approveMinutesResultSchema,
  minutesListSchema,
  minutesSchema,
} from '@db/contracts/governance';

import { NotFoundError } from '@/data/errors';
import type { MinutesRepository } from '@/data/repositories';
import type { ID } from '@/domain';
import type {
  AbsenceFlag,
  ApproveMinutesResult,
  Minutes,
  MinutesInput,
} from '@/domain/types/minutes';

import { isUuid } from '../dto';
import { callRpc, type SupabaseDeps } from '../rpc';

/** `save_minutes` p_data: the attendance visitor travels as two flat keys. */
export function minutesPayload(input: MinutesInput): Record<string, unknown> {
  return {
    number: input.number ?? null,
    year: input.year ?? null,
    meetingDate: input.meetingDate,
    place: input.place,
    eventId: input.eventId,
    openedInitiatoryAt: input.openedInitiatoryAt,
    openedDemolayAt: input.openedDemolayAt,
    closedAt: input.closedAt,
    visitorsWelcomedBy: input.visitorsWelcomedBy,
    agenda: input.agenda,
    money: input.money,
    stations: input.stations.map((s) => ({
      officeCode: s.officeCode,
      personId: s.personId,
      userId: s.userId,
    })),
    attendance: input.attendance.map((a) => ({
      personId: a.personId,
      userId: a.userId,
      visitorName: a.visitor?.name ?? null,
      visitorChapter: a.visitor?.chapter ?? null,
      group: a.group,
      jurisdiction: a.jurisdiction,
      status: a.status,
    })),
    decisions: input.decisions.map((d) => ({
      officeCode: d.officeCode,
      personId: d.personId,
      userId: d.userId,
      kind: d.kind,
    })),
    ballot: input.ballot.map((b) => ({
      candidateName: b.candidateName,
      reading: b.reading,
      result: b.result,
    })),
  };
}

/**
 * Supabase `MinutesRepository` (M2e.3, M2e.4) over the band-94 minutes RPCs. The state machine,
 * the drafting and approval rights, the attendance mirror and the 317.9 check live in SQL.
 */
export function createSupabaseMinutesRepository(deps: SupabaseDeps): MinutesRepository {
  const entity = (id: ID) => ({ type: 'minutes', id });
  const guard = (id: ID) => {
    if (!isUuid(id)) throw new NotFoundError('minutes', id);
  };
  return {
    async list(query) {
      if (query.chapterId && !isUuid(query.chapterId)) {
        throw new NotFoundError('chapter', query.chapterId);
      }
      const dto = await callRpc(
        deps,
        'list_minutes',
        { p_chapter: query.chapterId ?? null, p_status: query.status ?? null },
        { contract: minutesListSchema },
      );
      return dto;
    },

    async get(minutesId) {
      guard(minutesId);
      const dto = await callRpc(
        deps,
        'get_minutes',
        { p_id: minutesId },
        { entity: entity(minutesId), contract: minutesSchema },
      );
      return dto as Minutes;
    },

    async save(minutesId, chapterId, input) {
      if (minutesId !== null) guard(minutesId);
      if (minutesId === null && !isUuid(chapterId)) throw new NotFoundError('chapter', chapterId);
      const dto = await callRpc(
        deps,
        'save_minutes',
        {
          p_id: minutesId,
          p_chapter: minutesId === null ? chapterId : null,
          p_data: minutesPayload(input),
        },
        { audited: true, contract: minutesSchema },
      );
      return dto as Minutes;
    },

    async submit(minutesId) {
      guard(minutesId);
      const dto = await callRpc(
        deps,
        'submit_minutes',
        { p_id: minutesId },
        { audited: true, entity: entity(minutesId), contract: minutesSchema },
      );
      return dto as Minutes;
    },

    async returnToDraft(minutesId, note) {
      guard(minutesId);
      const dto = await callRpc(
        deps,
        'return_minutes',
        { p_id: minutesId, p_note: note },
        { audited: true, entity: entity(minutesId), contract: minutesSchema },
      );
      return dto as Minutes;
    },

    async approve(minutesId) {
      guard(minutesId);
      const dto = await callRpc(
        deps,
        'approve_minutes',
        { p_id: minutesId },
        { audited: true, entity: entity(minutesId), contract: approveMinutesResultSchema },
      );
      return dto as ApproveMinutesResult;
    },

    async reopen(minutesId, reason) {
      guard(minutesId);
      const dto = await callRpc(
        deps,
        'reopen_minutes',
        { p_id: minutesId, p_reason: reason },
        { audited: true, entity: entity(minutesId), contract: minutesSchema },
      );
      return dto as Minutes;
    },

    async approveExcuse(attendanceId, note) {
      guard(attendanceId);
      const dto = await callRpc(
        deps,
        'approve_excuse',
        { p_attendance: attendanceId, p_note: note },
        { audited: true, contract: minutesSchema },
      );
      return dto as Minutes;
    },

    async absenceFlags(chapterId) {
      if (!isUuid(chapterId)) throw new NotFoundError('chapter', chapterId);
      const dto = await callRpc(
        deps,
        'office_absence_flags',
        { p_chapter: chapterId },
        { entity: { type: 'chapter', id: chapterId }, contract: absenceFlagsSchema },
      );
      return dto as AbsenceFlag[];
    },
  };
}
