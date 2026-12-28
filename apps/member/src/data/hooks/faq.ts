import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import type { FaqInput, ID, WelcomeAudience, WelcomeLanguage, WelcomeSectionTexts } from '@/domain';

import { queryKeys } from './queryKeys';

/** The help center (M2h.9): the FAQ for every reader, the editor list and the support address. */
export function useFaq() {
  return useQuery({ queryKey: queryKeys.faq.list(), queryFn: () => repositories.faq.list() });
}

export function useFaqAll(options: { enabled: boolean }) {
  return useQuery({
    queryKey: queryKeys.faq.listAll(),
    queryFn: () => repositories.faq.listAll(),
    enabled: options.enabled,
  });
}

export function useSupportEmail(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.faq.supportEmail(),
    queryFn: () => repositories.faq.supportEmail(),
    enabled: options.enabled ?? true,
  });
}

function useFaqMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.faq.all }),
  });
}

export const useUpsertFaq = () =>
  useFaqMutation((vars: { id: ID | null; input: FaqInput }) =>
    repositories.faq.upsert(vars.id, vars.input),
  );
export const useDeleteFaq = () => useFaqMutation((id: ID) => repositories.faq.remove(id));
export const useReorderFaq = () => useFaqMutation((ids: ID[]) => repositories.faq.reorder(ids));
export const useSetSupportEmail = () =>
  useFaqMutation((value: string) => repositories.faq.setSupportEmail(value));

/** The stored welcome page texts ('' = the default text of the app). */
export function useWelcomeTexts(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.faq.welcome(),
    queryFn: () => repositories.faq.welcomeTexts(),
    enabled: options.enabled ?? true,
    staleTime: 5 * 60 * 1000,
  });
}

export const useSetWelcomeTexts = () =>
  useFaqMutation(
    (vars: { audience: WelcomeAudience; language: WelcomeLanguage; texts: WelcomeSectionTexts }) =>
      repositories.faq.setWelcomeTexts(vars.audience, vars.language, vars.texts),
  );
