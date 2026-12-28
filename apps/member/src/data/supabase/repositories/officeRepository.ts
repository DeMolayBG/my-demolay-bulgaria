import {
  chapterOfficersSchema,
  officeTermListSchema,
  officeTermSchema,
  recordOfficeResultSchema,
} from '@db/contracts/governance';

import { NotFoundError } from '@/data/errors';
import type { OfficeRepository } from '@/data/repositories';
import type { ChapterOfficers, OfficeTermView, RecordOfficeResult } from '@/domain/types/offices';

import { isUuid } from '../dto';
import { callRpc, type SupabaseDeps } from '../rpc';

/**
 * Supabase `OfficeRepository` (M2e.2) over the band-94 office RPCs: `chapter_officers`,
 * `list_office_terms`, `record_office`, `end_office` and `correct_office_term`. The recorder rule,
 * eligibility, succession and the role projection live in SQL; a refusal is a ForbiddenError with
 * the rule's reason (`supabase/errors.ts` maps the hint).
 */
export function createSupabaseOfficeRepository(deps: SupabaseDeps): OfficeRepository {
  const term = (id: string) => ({ type: 'office_term', id });
  return {
    async listOfficers(chapterId) {
      if (!isUuid(chapterId)) throw new NotFoundError('chapter', chapterId);
      const dto = await callRpc(
        deps,
        'chapter_officers',
        { p_chapter: chapterId },
        { entity: { type: 'chapter', id: chapterId }, contract: chapterOfficersSchema },
      );
      return dto as ChapterOfficers;
    },

    async listTerms(query) {
      if (query.chapterId !== null && !isUuid(query.chapterId)) {
        throw new NotFoundError('chapter', query.chapterId);
      }
      const dto = await callRpc(
        deps,
        'list_office_terms',
        {
          p_chapter: query.chapterId,
          p_office: query.officeCode ?? null,
          p_include_ended: query.includeEnded ?? false,
        },
        { contract: officeTermListSchema },
      );
      return dto as OfficeTermView[];
    },

    // No RPC: the recorder rule is display only on the client and record_office re-checks it, so
    // the adapter lets the form through and the screen shows the server's refusal.
    checkRecord() {
      return Promise.resolve({ allowed: true, reason: null });
    },

    async recordOffice(input) {
      const dto = await callRpc(
        deps,
        'record_office',
        {
          p_chapter: input.chapterId,
          p_office: input.officeCode,
          p_person: input.personId,
          p_user: input.userId,
          p_starts_on: input.startsOn,
          p_basis: input.basis,
          p_minutes: input.basis === 'minutes' ? (input.minutesId ?? null) : null,
          p_reason: input.basis === 'admin' ? (input.reason ?? null) : null,
        },
        { audited: true, contract: recordOfficeResultSchema },
      );
      return dto as RecordOfficeResult;
    },

    async endOffice(termId, input) {
      if (!isUuid(termId)) throw new NotFoundError('office_term', termId);
      const dto = await callRpc(
        deps,
        'end_office',
        {
          p_term: termId,
          p_reason: input.reason,
          p_note: input.note ?? null,
          p_minutes: input.minutesId ?? null,
        },
        { audited: true, entity: term(termId), contract: officeTermSchema },
      );
      return dto as OfficeTermView;
    },

    async correctTerm(termId, input) {
      if (!isUuid(termId)) throw new NotFoundError('office_term', termId);
      const dto = await callRpc(
        deps,
        'correct_office_term',
        {
          p_term: termId,
          p_starts_on: input.startsOn ?? null,
          p_closed_on: input.closedOn ?? null,
          p_reason: input.reason,
        },
        { audited: true, entity: term(termId), contract: officeTermSchema },
      );
      return dto as OfficeTermView;
    },
  };
}
