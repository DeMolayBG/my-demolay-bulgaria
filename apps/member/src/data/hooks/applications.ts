import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import type {
  ApplicationFilter,
  ApplicationFormGuard,
  ApplicationPatch,
  ApplicationStep,
  ApplicationSubmitInput,
  ID,
  ISODate,
} from '@/domain';

import { queryKeys } from './queryKeys';

/** Membership applications (M2h.10): the public form and the Chairman's review. */
export function useApplyChapters() {
  return useQuery({
    queryKey: queryKeys.applications.chapters(),
    queryFn: () => repositories.applications.chapters(),
    staleTime: 5 * 60_000,
  });
}

/** The form token: fetched once when the form opens, never refetched behind the visitor's back. */
export function useApplyFormToken() {
  return useQuery({
    queryKey: [...queryKeys.applications.all, 'formToken'],
    queryFn: () => repositories.applications.formToken(),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

export function useSubmitApplication() {
  return useMutation({
    mutationFn: (vars: { input: ApplicationSubmitInput; guard: ApplicationFormGuard }) =>
      repositories.applications.submit(vars.input, vars.guard),
  });
}

export function useApplications(filter: ApplicationFilter = {}) {
  return useQuery({
    queryKey: queryKeys.applications.list(filter),
    queryFn: () => repositories.applications.list(filter),
  });
}

export function useApplication(id: ID) {
  return useQuery({
    queryKey: queryKeys.applications.detail(id),
    queryFn: () => repositories.applications.get(id),
  });
}

export function useApplicationRestricted(id: ID, options: { enabled: boolean }) {
  return useQuery({
    queryKey: queryKeys.applications.restricted(id),
    queryFn: () => repositories.applications.restrictedGet(id),
    enabled: options.enabled,
  });
}

function useApplicationMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.applications.all }),
  });
}

export const useUpdateApplication = () =>
  useApplicationMutation((vars: { id: ID; patch: ApplicationPatch }) =>
    repositories.applications.update(vars.id, vars.patch),
  );
export const useStartApplicationReview = () =>
  useApplicationMutation((id: ID) => repositories.applications.startReview(id));
export const useRecordApplicationStep = () =>
  useApplicationMutation((vars: { id: ID; step: ApplicationStep; on: ISODate }) =>
    repositories.applications.recordStep(vars.id, vars.step, vars.on),
  );
export const useMarkApplicationReady = () =>
  useApplicationMutation((id: ID) => repositories.applications.markReady(id));
export const useRecordApplicationBallot = () =>
  useApplicationMutation((vars: { id: ID; minutesId: ID }) =>
    repositories.applications.recordBallot(vars.id, vars.minutesId),
  );
export const useInitiateApplication = () =>
  useApplicationMutation((vars: { id: ID; on: ISODate }) =>
    repositories.applications.initiate(vars.id, vars.on),
  );
export const useWithdrawApplication = () =>
  useApplicationMutation((id: ID) => repositories.applications.withdraw(id));
