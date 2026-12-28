import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import { idempotent } from '@/data/requestId';
import type { ID } from '@/domain';
import type {
  ChapterOfficers,
  CorrectTermInput,
  EndOfficeInput,
  OfficeCheck,
  OfficeTermQuery,
  OfficeTermView,
  RecordOfficeInput,
} from '@/domain/types/offices';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

/** A recorded or ended office moves a role: the holder's access, the roles screen and the audit change. */
const AFTER_OFFICE_WRITE = ['offices', 'roles', 'minutes', 'chapterSetup', 'audit'] as const;

/** The Offices panel of a chapter (chapter.read). Key: offices.officers(chapterId) */
export function useChapterOfficers(
  chapterId: ID | null | undefined,
  options?: QueryOptions<ChapterOfficers>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.offices.officers(chapterId ?? ''),
    queryFn: () => repositories.offices.listOfficers(chapterId ?? ''),
    enabled: !!chapterId && (options?.enabled ?? true),
  });
}

/** Terms of a chapter, history included for recorders and admins. Key: offices.terms(query) */
export function useOfficeTerms(
  query: OfficeTermQuery | null,
  options?: QueryOptions<OfficeTermView[]>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.offices.terms(query ?? { chapterId: null }),
    queryFn: () => repositories.offices.listTerms(query ?? { chapterId: null }),
    enabled: !!query && (options?.enabled ?? true),
  });
}

/** The recorder rule for a draft of the record form (display only; the server re-checks). */
export function useCheckRecordOffice(
  input: RecordOfficeInput | null,
  options?: QueryOptions<OfficeCheck>,
) {
  return useQuery({
    ...options,
    queryKey: [...queryKeys.offices.all, 'check', input] as const,
    queryFn: () =>
      input
        ? repositories.offices.checkRecord(input)
        : Promise.resolve({ allowed: false, reason: null }),
    enabled: !!input && (options?.enabled ?? true),
  });
}

export function useRecordOffice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordOfficeInput) =>
      idempotent(() => repositories.offices.recordOffice(input)),
    onSuccess: () => invalidateDomains(client, [...AFTER_OFFICE_WRITE]),
  });
}

export function useEndOffice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ termId, input }: { termId: ID; input: EndOfficeInput }) =>
      idempotent(() => repositories.offices.endOffice(termId, input)),
    onSuccess: () => invalidateDomains(client, [...AFTER_OFFICE_WRITE]),
  });
}

export function useCorrectOfficeTerm() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ termId, input }: { termId: ID; input: CorrectTermInput }) =>
      idempotent(() => repositories.offices.correctTerm(termId, input)),
    onSuccess: () => invalidateDomains(client, [...AFTER_OFFICE_WRITE]),
  });
}
