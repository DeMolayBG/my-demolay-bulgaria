import {
  chapterSetupGapsSchema,
  setupAnswerSchema,
  setupProgressSchema,
} from '@db/contracts/governance';
import { z } from 'zod';

import { NotFoundError } from '@/data/errors';
import type { ChapterSetupRepository } from '@/data/repositories';
import type { ChapterSetupGaps, SetupAnswer } from '@/domain/types/chapterSetup';

import { isUuid } from '../dto';
import { callRpc, type SupabaseDeps } from '../rpc';

const answerListSchema = z.array(setupAnswerSchema);

/** Supabase `ChapterSetupRepository` (M2e.5) over the band-94 setup RPCs (rule 6 lives in SQL). */
export function createSupabaseChapterSetupRepository(deps: SupabaseDeps): ChapterSetupRepository {
  const chapter = (id: string) => ({ type: 'chapter', id });
  return {
    async gaps(chapterId) {
      if (!isUuid(chapterId)) throw new NotFoundError('chapter', chapterId);
      const dto = await callRpc(
        deps,
        'chapter_setup_gaps',
        { p_chapter: chapterId },
        { entity: chapter(chapterId), contract: chapterSetupGapsSchema },
      );
      return dto as ChapterSetupGaps;
    },

    async answer(chapterId, answers) {
      if (!isUuid(chapterId)) throw new NotFoundError('chapter', chapterId);
      const dto = await callRpc(
        deps,
        'answer_chapter_setup',
        {
          p_chapter: chapterId,
          p_answers: answers.map((a) => ({
            kind: a.kind,
            officeCode: a.officeCode ?? null,
            personId: a.personId ?? null,
            userId: a.userId ?? null,
            answer: a.answer,
            startsOn: a.startsOn ?? null,
          })),
        },
        { audited: true, entity: chapter(chapterId), contract: answerListSchema },
      );
      return dto as SetupAnswer[];
    },

    async review(answerId, decision) {
      if (!isUuid(answerId)) throw new NotFoundError('chapter_setup', answerId);
      const dto = await callRpc(
        deps,
        'review_chapter_setup',
        { p_answer: answerId, p_decision: decision },
        {
          audited: true,
          entity: { type: 'chapter_setup', id: answerId },
          contract: setupAnswerSchema,
        },
      );
      return dto as SetupAnswer;
    },

    async defer(chapterId) {
      if (!isUuid(chapterId)) throw new NotFoundError('chapter', chapterId);
      return callRpc(
        deps,
        'chapter_setup_defer',
        { p_chapter: chapterId },
        { entity: chapter(chapterId), contract: setupProgressSchema },
      );
    },
  };
}
