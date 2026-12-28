import type {
  ApplicationDetail,
  ApplicationFilter,
  ApplicationFormGuard,
  ApplicationPatch,
  ApplicationRestricted,
  ApplicationStep,
  ApplicationSubmitInput,
  ApplicationSummary,
  ApplyChapterOption,
  ID,
  ISODate,
} from '@/domain';

/**
 * Membership applications (M2h.10). SQL is the source of truth (20260101970330 to 970360); the mock
 * repeats every rule with the same error keys. The public form goes through the
 * `application-submit` edge function, never straight to the service-only function.
 */
export interface ApplicationRepository {
  /** The chapters the public form lists (`public_chapters`; no sign-in). */
  chapters(): Promise<ApplyChapterOption[]>;
  /** `application-submit` / token — the signed start of the form (the fill-time check). */
  formToken(): Promise<string>;
  /**
   * `application-submit` / submit — the reference only, identical for a resubmit.
   * @throws ValidationError `applyDb.errors.*` per field; RateLimitedError or ConflictError
   *   `applyDb.errors.rateLimited` / `chapterFull`.
   */
  submit(
    input: ApplicationSubmitInput,
    guard: ApplicationFormGuard,
  ): Promise<{ reference: string }>;
  /** POST rpc/applications_list — newest first, at most 100. */
  list(filter?: ApplicationFilter): Promise<ApplicationSummary[]>;
  /** POST rpc/application_get — audited when it includes the sponsors. */
  get(id: ID): Promise<ApplicationDetail>;
  /** POST rpc/application_restricted_get — person.restricted.read only; audited. */
  restrictedGet(id: ID): Promise<ApplicationRestricted>;
  /** POST rpc/application_update — submitted or in review only; never the birth date or the answers. */
  update(id: ID, patch: ApplicationPatch): Promise<ApplicationDetail>;
  /** POST rpc/application_start_review — submitted to in review. */
  startReview(id: ID): Promise<ApplicationDetail>;
  /** POST rpc/application_record_step — a reading or the interview, in order. */
  recordStep(id: ID, step: ApplicationStep, on: ISODate): Promise<ApplicationDetail>;
  /** POST rpc/application_mark_ready — needs both readings and the interview. */
  markReady(id: ID): Promise<ApplicationDetail>;
  /** POST rpc/application_record_ballot — the result is read from the approved minutes. */
  recordBallot(id: ID, minutesId: ID): Promise<ApplicationDetail>;
  /** POST rpc/application_initiate — creates the registry person and scrubs the application. */
  initiate(id: ID, on: ISODate): Promise<{ application: ApplicationDetail; personId: ID }>;
  /** POST rpc/application_withdraw — scrubs the application. */
  withdraw(id: ID): Promise<ApplicationDetail>;
}
