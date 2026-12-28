import {
  applicationDetailSchema,
  applicationInitiateSchema,
  applicationListSchema,
  applicationRestrictedSchema,
} from '@db/contracts/apply';
import {
  applicationSubmitResponseSchema,
  applicationTokenResponseSchema,
} from '@db/contracts/functions';
import { z } from 'zod';

import { NotFoundError } from '@/data/errors';
import type { ApplicationRepository } from '@/data/repositories';
import type { ApplicationDetail, ApplyChapterOption } from '@/domain';

import { isUuid, localized } from '../dto';
import { toSupabaseError } from '../errors';
import { invokeFunction } from '../functions';
import { callRpc, type SupabaseDeps } from '../rpc';

const chapterRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name_en: z.string(),
  name_bg: z.string(),
});

/**
 * Supabase `ApplicationRepository` (M2h.10) over the band-97 application RPCs; the public form goes
 * through the `application-submit` edge function (M2h.11). Every rule is in SQL.
 */
export function createSupabaseApplicationRepository(deps: SupabaseDeps): ApplicationRepository {
  const entity = (id: string) => ({ type: 'application', id });
  const detail = async (
    name: string,
    id: string,
    args: Record<string, unknown> = {},
  ): Promise<ApplicationDetail> => {
    if (!isUuid(id)) throw new NotFoundError('application', id);
    const dto = await callRpc(
      deps,
      name,
      { p_id: id, ...args },
      { audited: true, entity: entity(id), contract: applicationDetailSchema },
    );
    return dto;
  };

  return {
    async chapters() {
      const { data, error } = await deps.client
        .from('public_chapters')
        .select('id, slug, name_en, name_bg')
        .order('name_en');
      if (error) throw toSupabaseError(error);
      const rows = z.array(chapterRowSchema).parse(data ?? []);
      return rows.map((row): ApplyChapterOption => ({
        id: row.id,
        slug: row.slug,
        name: localized(row.name_en, row.name_bg),
      }));
    },

    async formToken() {
      const answer = await invokeFunction(
        deps,
        'application-submit',
        { action: 'token' },
        applicationTokenResponseSchema,
      );
      return answer.token;
    },

    async submit(input, guard) {
      return invokeFunction(
        deps,
        'application-submit',
        {
          action: 'submit',
          token: guard.token,
          website: guard.website,
          ...(guard.turnstileToken && { turnstileToken: guard.turnstileToken }),
          input,
        },
        applicationSubmitResponseSchema,
      );
    },

    async list(filter = {}) {
      const dto = await callRpc(
        deps,
        'applications_list',
        { p_chapter: filter.chapterId ?? null, p_status: filter.status ?? null },
        { contract: applicationListSchema },
      );
      return dto;
    },

    async get(id) {
      if (!isUuid(id)) throw new NotFoundError('application', id);
      const dto = await callRpc(
        deps,
        'application_get',
        { p_id: id },
        { entity: entity(id), contract: applicationDetailSchema },
      );
      return dto;
    },

    async restrictedGet(id) {
      if (!isUuid(id)) throw new NotFoundError('application', id);
      const dto = await callRpc(
        deps,
        'application_restricted_get',
        { p_id: id },
        { entity: entity(id), contract: applicationRestrictedSchema },
      );
      return dto;
    },

    update: (id, patch) => detail('application_update', id, { p_patch: patch }),
    startReview: (id) => detail('application_start_review', id),
    recordStep: (id, step, on) => detail('application_record_step', id, { p_step: step, p_on: on }),
    markReady: (id) => detail('application_mark_ready', id),
    recordBallot: async (id, minutesId) => {
      if (!isUuid(minutesId)) throw new NotFoundError('chapter_minutes', minutesId);
      return detail('application_record_ballot', id, { p_minutes_id: minutesId });
    },

    async initiate(id, on) {
      if (!isUuid(id)) throw new NotFoundError('application', id);
      const dto = await callRpc(
        deps,
        'application_initiate',
        { p_id: id, p_on: on },
        { audited: true, entity: entity(id), contract: applicationInitiateSchema },
      );
      return dto;
    },

    withdraw: (id) => detail('application_withdraw', id),
  };
}
