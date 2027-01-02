import { z } from 'zod';

/**
 * Edge function contracts (M4a decision 16, "Function contracts handed to M4b" in
 * docs/milestones/M4a.md, and "Function contracts" in docs/milestones/M4b.md). The app calls
 * `signup`, `invitation-email`, `resource-download` and `avatar-resize`; GoTrue calls `send-email`
 * and `send-sms`; the scheduler, the tests and the owner call the rest. The functions live under
 * supabase/functions/<name>.
 *
 * Rules for this file: it imports only `zod`, so the Deno functions can import it too; it has no
 * side effects and imports nothing from vitest (gen-db.ts and shape-check.ts import every contract
 * file eagerly); no export ends in `_FIELDS` (gen-db.ts reads those as table shapes). The enums
 * below repeat the app's domain constants because `@/domain` is not reachable from Deno;
 * supabase/functions-contract.test.ts pins them to the domain.
 *
 * Every function answers `Content-Type: application/json`. An error is the body
 * `{ error: { status, key, params?, field?, retryAfterSeconds? } }` with the same HTTP status.
 * The function names are the paths under `/functions/v1/`.
 */

export const FUNCTION_NAMES = [
  'signup',
  'resource-download',
  'invitation-email',
  'claim-send',
  'avatar-resize',
  'send-email',
  'send-sms',
  'send-outbox',
  'push-send',
  'scheduled',
  'health',
  'dev-sink',
  'payment-checkout',
  'payment-webhook',
  'donation-cancel',
  'usage-session',
  'image-scrub',
  'application-submit',
  'enquiry-submit',
] as const;
export type FunctionName = (typeof FUNCTION_NAMES)[number];

export const FUNCTION_ERROR_STATUSES = [401, 403, 404, 409, 413, 415, 422, 429, 500, 503] as const;
export type FunctionErrorStatus = (typeof FUNCTION_ERROR_STATUSES)[number];

/** Same values as `MEMBER_TYPES` in apps/member/src/domain/types/access.ts. */
export const SIGNUP_MEMBER_TYPES = ['active', 'senior', 'advisor', 'parent'] as const;
/** Same values as `CONSENT_KINDS` in apps/member/src/domain/types/members.ts. */
export const SIGNUP_CONSENT_KINDS = ['privacy', 'terms', 'photo'] as const;
/** The message language of a member (`members.language`, M4a decision 42). */
export const MESSAGE_LANGUAGES = ['bg', 'en'] as const;
export type MessageLanguage = (typeof MESSAGE_LANGUAGES)[number];

/** Any Postgres `uuid`: seeded ids are plain hashes, which the strict RFC check of `z.uuid()` refuses. */
const uuid = z.guid();
const isoDateTime = z.iso.datetime({ offset: true });
const sixDigits = z.string().regex(/^\d{6}$/);
const errorParam = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** The error body every function returns with a non-2xx status. */
export const functionErrorBodySchema = z.strictObject({
  error: z.strictObject({
    status: z.literal(FUNCTION_ERROR_STATUSES),
    /** An i18n key the app can show, e.g. `common.errors.rateLimited`. */
    key: z.string().min(1),
    params: z.record(z.string(), errorParam).optional(),
    /** The input field the error belongs to, when there is one. */
    field: z.string().min(1).optional(),
    retryAfterSeconds: z.number().int().nonnegative().optional(),
  }),
});
export type FunctionErrorBody = z.infer<typeof functionErrorBodySchema>;

// ---- signup (anonymous: anon key, no session) --------------------------------------------------

/**
 * What the signup screen sends to `start`. Keys match `SignupInput` in the app and the keys that
 * `signup_start(p jsonb, ...)` reads; SQL validates the values. `language` is the interface
 * language when the signup starts (M4a decision 42); without it SQL stores `bg`.
 */
export const signupFunctionInputSchema = z.strictObject({
  memberType: z.enum(SIGNUP_MEMBER_TYPES),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  phone: z.string(),
  birthDate: z.string(),
  chapterId: z.string(),
  demId: z.string().nullable(),
  childDemId: z.string().nullable(),
  password: z.string(),
  consents: z.strictObject({ privacy: z.boolean(), terms: z.boolean(), photo: z.boolean() }),
  /** The document versions the client was shown (from `signup_options`); SQL refuses a stale one. */
  consentVersions: z.strictObject({ privacy: z.string(), terms: z.string(), photo: z.string() }),
  invitationToken: z.string().nullable().optional(),
  language: z.enum(MESSAGE_LANGUAGES).optional(),
  /** A minor's claim only (M2d): the parent's email, required below 18; SQL validates it. */
  parentEmail: z.string().optional(),
});
export type SignupFunctionInput = z.infer<typeof signupFunctionInputSchema>;

const turnstileToken = z.string().min(1).max(2048);

export const signupRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('start'),
    input: signupFunctionInputSchema,
    /** The Cloudflare Turnstile token of the human check; required when the function has a secret (single use). */
    turnstileToken: turnstileToken.optional(),
  }),
  z.strictObject({
    action: z.literal('resend'),
    signupId: uuid,
    turnstileToken: turnstileToken.optional(),
  }),
  z.strictObject({
    action: z.literal('verify'),
    signupId: uuid,
    emailCode: sixDigits,
    /** Absent when the signup was told that no phone code is sent (the phone_verification switch is off). */
    phoneCode: sixDigits.optional(),
  }),
]);
export type SignupRequest = z.infer<typeof signupRequestSchema>;

/**
 * `phoneCode` says whether a code was texted: false while the phone_verification switch is off
 * (DECISIONS 2026-12-23), when the email code alone confirms the signup.
 */
export const signupStartResponseSchema = z.strictObject({
  signupId: uuid,
  expiresAt: isoDateTime,
  phoneCode: z.boolean(),
});
export const signupResendResponseSchema = z.strictObject({
  expiresAt: isoDateTime,
  phoneCode: z.boolean(),
});
export const signupVerifyResponseSchema = z.discriminatedUnion('verified', [
  z.strictObject({
    verified: z.literal(true),
    status: z.enum(['pending_verification', 'active']),
  }),
  z.strictObject({
    verified: z.literal(false),
    error: z.enum(['signup.errors.wrongCode', 'signup.errors.tooManyAttempts']),
    field: z.enum(['emailCode', 'phoneCode']).nullable(),
    attemptsLeft: z.number().int().nonnegative(),
  }),
]);
export type SignupStartResponse = z.infer<typeof signupStartResponseSchema>;
export type SignupResendResponse = z.infer<typeof signupResendResponseSchema>;
export type SignupVerifyResponse = z.infer<typeof signupVerifyResponseSchema>;

// ---- resource-download (signed-in member) -----------------------------------------------------

export const resourceDownloadRequestSchema = z.strictObject({ resourceId: uuid });
export type ResourceDownloadRequest = z.infer<typeof resourceDownloadRequestSchema>;

/** `url` is valid for at most 60 seconds; `watermarkedFor` is set for rituals only. */
export const resourceDownloadResponseSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
  fileName: z.string().min(1),
  contentType: z.string().min(1),
  fileSize: z.number().int().nonnegative(),
  requestedAt: isoDateTime,
  watermarkedFor: z.strictObject({ en: z.string(), bg: z.string() }).nullable(),
});
export type ResourceDownloadResponse = z.infer<typeof resourceDownloadResponseSchema>;

// ---- invitation-email (signed-in inviter) -----------------------------------------------------

/**
 * The raw token returned once by `invitation_create` or `invitation_resend`; never a link. The
 * function checks the caller, the token hash and the invitation's state, builds the link itself
 * from an allow-listed origin and mails the invitation's own address only. Any other key (such as
 * `link`) is refused by the strict schema.
 */
export const invitationEmailRequestSchema = z.strictObject({
  invitationId: uuid,
  token: z.string().min(1),
});
export const invitationEmailResponseSchema = z.strictObject({ queued: z.literal(true) });
export type InvitationEmailRequest = z.infer<typeof invitationEmailRequestSchema>;
export type InvitationEmailResponse = z.infer<typeof invitationEmailResponseSchema>;

// ---- claim-send (signed-in system administrator, M2d.9) ---------------------------------------

/**
 * Opens a rollout wave or sends reminders: the function checks the caller's JWT for `system.manage`,
 * asks `service_wave_claim_batch` for the links and mails each one itself, so a link never reaches
 * the browser. `personIds` (one to five) is the "Send link now" action; then `wave` may be left out
 * and the function reads the person's own wave. `requestId` is the audit request id of the action
 * (a repeat answers with nothing new). The answer holds counts only: `sent` links mailed, `failed`
 * links created whose mail failed (a reminder renews them), `skipped` people asked for and not
 * linked.
 *
 * Not in `FUNCTION_NAMES` and `FUNCTION_CONTRACTS` yet: those lists are pinned to `config.jsonc`,
 * which is M4b's. Add the name there with `"verify_jwt": false` and these two schemas as its entry.
 */
export const claimSendWaveRequestSchema = z
  .strictObject({
    wave: z.number().int().min(1).max(3).optional(),
    requestId: uuid,
    reminder: z.boolean().optional(),
    chapterId: uuid.optional(),
    personIds: z.array(uuid).min(1).max(5).optional(),
  })
  .refine((value) => value.wave !== undefined || value.personIds !== undefined);
/** At most this many links per launch call (`LAUNCH_CHUNK_MAX` in SQL), so a lost call strands few. */
export const LAUNCH_CHUNK_MAX = 25;
/**
 * Launch invitations (2027-01-02, docs/PRODUCTION-RUNBOOK.md "Launch invitations"): one chunk of claim links to
 * the pre-loaded people, independent of the waves, from `service_launch_claim_batch`. Sent by the operator's script
 * (`x-dm-cron-key` with `CRON_SECRET`, and `actorId`, a system administrator that SQL re-checks) or by a signed-in
 * system administrator (no `actorId`: the caller is the actor). `days`: never again within that many days of the last
 * delivered link unless `force`; `resend`: also renew and re-send links that are still valid; `personId`: one
 * record only.
 */
export const claimSendLaunchRequestSchema = z.strictObject({
  launch: z.literal(true),
  requestId: uuid,
  limit: z.number().int().min(1).max(LAUNCH_CHUNK_MAX),
  days: z.number().int().min(1).max(365).optional(),
  resend: z.boolean().optional(),
  force: z.boolean().optional(),
  chapterId: uuid.optional(),
  personId: uuid.optional(),
  actorId: uuid.optional(),
});
export const claimSendRequestSchema = z.union([
  claimSendLaunchRequestSchema,
  claimSendWaveRequestSchema,
]);
export const claimSendResponseSchema = z.strictObject({
  wave: z.number().int().min(1).max(3),
  sent: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  delivery: z.literal('email'),
});
/**
 * Counts only. `failed`: mails the provider refused; `released`: links not mailed because the daily budget or the
 * sender stopped the chunk (a run that starts 15 minutes later or more re-sends both); `remaining`: people still
 * eligible after this chunk; `capped`:
 * the day's launch budget or the sender stopped the chunk, so the caller stops until tomorrow or the sender is fixed.
 */
export const claimSendLaunchResponseSchema = z.strictObject({
  launch: z.literal(true),
  sent: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  released: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  capped: z.boolean(),
  delivery: z.literal('email'),
});
export const claimSendAnyResponseSchema = z.union([
  claimSendLaunchResponseSchema,
  claimSendResponseSchema,
]);
export type ClaimSendRequest = z.infer<typeof claimSendRequestSchema>;
export type ClaimSendResponse = z.infer<typeof claimSendResponseSchema>;
export type ClaimSendWaveRequest = z.infer<typeof claimSendWaveRequestSchema>;
export type ClaimSendLaunchRequest = z.infer<typeof claimSendLaunchRequestSchema>;
export type ClaimSendLaunchResponse = z.infer<typeof claimSendLaunchResponseSchema>;

// ---- avatar-resize (signed-in member) ---------------------------------------------------------

/**
 * `path` is an object the caller uploaded. Without `bucket` it is in `avatars` under `<uid>/avatar/` and the copy is a
 * square of at most 512 pixels. With `bucket` 'event-images' (`events/<event>/<uuid>.<ext>`) or 'post-photos'
 * (`<post>/<uuid>.<ext>`) the copy keeps the whole picture, at most 1600 pixels on the longest side, and is written
 * and the original removed with the caller's own rights.
 */
export const PHOTO_BUCKETS = ['event-images', 'post-photos'] as const;
export const avatarResizeRequestSchema = z.strictObject({
  path: z.string().min(1).max(300),
  bucket: z.enum(PHOTO_BUCKETS).optional(),
});
/** The new object; the app passes `path` to `update_own_profile` as `avatarUrl`. */
export const avatarResizeResponseSchema = z.strictObject({
  path: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  bytes: z.number().int().positive(),
});
export type AvatarResizeRequest = z.infer<typeof avatarResizeRequestSchema>;
export type AvatarResizeResponse = z.infer<typeof avatarResizeResponseSchema>;

// ---- usage-session and image-scrub (M2g.7) ------------------------------------------------------

/**
 * `usage-session` (signed-in member, once per sign-in): no body field is read. The client address comes
 * from the platform header (`clientIp`), never from the browser; the city and country from the
 * self-hosted geo database. The answer is the session id the app keeps in memory for its event posts.
 */
export const usageSessionRequestSchema = z.strictObject({});
export const usageSessionResponseSchema = z.strictObject({ sessionId: uuid });
export type UsageSessionResponse = z.infer<typeof usageSessionResponseSchema>;

/**
 * `image-scrub`: removes every metadata block from an uploaded library image, and the filming location
 * from an uploaded library MP4, in place (same object name), then writes the scrub mark that approval needs.
 * A member names `{ bucket: 'resources', path }` of their own reservation; the scheduler sends
 * `{ sweep: true }` with `x-dm-cron-key` and every unmarked image older than 15 minutes in the four buckets is
 * scrubbed (avatars, event and post photos are re-encoded by `avatar-resize` and only marked there).
 */
export const SCRUB_BUCKETS = ['avatars', 'post-photos', 'event-images', 'resources'] as const;
export const imageScrubRequestSchema = z.union([
  z.strictObject({ bucket: z.literal('resources'), path: z.string().min(1).max(1024) }),
  z.strictObject({ sweep: z.literal(true) }),
]);
/** The answer to a member's call: the clean object (`width` and `height` are 0 for a video). */
export const imageScrubResultSchema = z.strictObject({
  path: z.string().min(1),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  bytes: z.number().int().positive(),
  scrubbed: z.literal(true),
});
export const imageScrubResponseSchema = z.union([
  imageScrubResultSchema,
  z.strictObject({ swept: z.number().int().nonnegative(), failed: z.number().int().nonnegative() }),
]);
export type ImageScrubResult = z.infer<typeof imageScrubResultSchema>;
export type ImageScrubRequest = z.infer<typeof imageScrubRequestSchema>;
export type ImageScrubResponse = z.infer<typeof imageScrubResponseSchema>;

// ---- send-email and send-sms (GoTrue auth hooks, Standard Webhooks signature) -----------------

/**
 * The parts of GoTrue's payload the hooks read; everything else is ignored (GoTrue adds fields).
 * Captured from the local stack on 2026-12-22 (supabase/functions/send-email/fixtures,
 * supabase/functions/send-sms/fixtures).
 *
 * An `email_change` with double confirmation is ONE call with two codes: `token` is the code for the
 * current address (`user.email`), `token_new` the code for the new one (`user.new_email`). The hash
 * names are the other way round (`token_hash_new` belongs to `token`); the hooks use no hash.
 */
const hookUser = z.looseObject({
  id: uuid,
  email: z.string().optional(),
  new_email: z.string().optional(),
  phone: z.string().optional(),
  new_phone: z.string().optional(),
});
export const sendEmailHookSchema = z.looseObject({
  user: hookUser,
  email_data: z.looseObject({
    email_action_type: z.string().min(1),
    token: z.string(),
    token_new: z.string().optional(),
  }),
});
/** `sms.phone` is the number the code goes to, digits only (no `+`), as GoTrue stores phones. */
export const sendSmsHookSchema = z.looseObject({
  user: hookUser,
  sms: z.looseObject({ otp: z.string().min(1), phone: z.string().min(1) }),
});
/** `{}` accepts the hook; with `error` GoTrue refuses the call and forwards `message` (an i18n key). */
export const hookResponseSchema = z.strictObject({
  error: z
    .strictObject({ http_code: z.number().int().min(400).max(599), message: z.string().min(1) })
    .optional(),
});
export type SendEmailHook = z.infer<typeof sendEmailHookSchema>;
export type SendSmsHook = z.infer<typeof sendSmsHookSchema>;
export type HookResponse = z.infer<typeof hookResponseSchema>;

// ---- send-outbox and scheduled (header x-dm-cron-key) -----------------------------------------

export const sendOutboxRequestSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('immediate'),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  z.strictObject({
    mode: z.literal('digest'),
    period: z.enum(['daily', 'weekly']),
    /** Only digests an earlier run could not send (a failed send, the daily cap, a lost worker). */
    retry: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
]);
const count = z.number().int().nonnegative();
export const sendOutboxResponseSchema = z.strictObject({
  claimed: count,
  sent: count,
  retried: count,
  failed: count,
  skipped: count,
  /** True when the daily email budget stopped the run; the rest waits until midnight UTC. */
  capped: z.boolean(),
});
export type SendOutboxRequest = z.infer<typeof sendOutboxRequestSchema>;

/** `POST push-send` (M2j.5), run by the scheduler every minute and after an important post. */
export const pushSendRequestSchema = z.strictObject({
  limit: z.number().int().min(1).max(200).optional(),
});
export const pushSendResponseSchema = z.strictObject({
  claimed: count,
  sent: count,
  gone: count,
  retried: count,
  failed: count,
});
export type PushSendRequest = z.infer<typeof pushSendRequestSchema>;
export type PushSendResponse = z.infer<typeof pushSendResponseSchema>;
export type SendOutboxResponse = z.infer<typeof sendOutboxResponseSchema>;

export const SCHEDULED_JOBS = [
  'purge',
  'sweep-storage',
  'audit-checkpoint',
  'auth-orphans',
  'senior-transition',
  'dues-daily',
  'enquiries-daily',
] as const;
export type ScheduledJob = (typeof SCHEDULED_JOBS)[number];
export const scheduledRequestSchema = z.strictObject({ job: z.enum(SCHEDULED_JOBS) });
/** `summary` holds counts and flags only, never personal data. */
export const scheduledResponseSchema = z.strictObject({
  job: z.enum(SCHEDULED_JOBS),
  ok: z.boolean(),
  summary: z.record(z.string(), z.unknown()),
});
export type ScheduledRequest = z.infer<typeof scheduledRequestSchema>;
export type ScheduledResponse = z.infer<typeof scheduledResponseSchema>;

// ---- health and dev-sink (GET) ----------------------------------------------------------------

/**
 * Without the cron key the answer is `{ ok }` only. With it, `clientIpTag` is the keyed hash prefix
 * of the client address the function sees (null when there is none), so the staging gate can prove
 * that a forged header does not change it.
 */
export const healthResponseSchema = z.strictObject({
  ok: z.boolean(),
  env: z.enum(['local', 'staging', 'production']).optional(),
  providers: z
    .strictObject({
      email: z.enum(['sink', 'resend', 'gmail']),
      sms: z.enum(['sink', 'twilio', 'none']),
      /** The card payment provider (M2f.5); `disabled` is not a failure, the Stripe account comes later. */
      payments: z.enum(['disabled', 'sink', 'stripe']),
    })
    .optional(),
  version: z.string().optional(),
  clientIpTag: z.string().nullable().optional(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** The query string of `dev-sink` (header x-dm-sink-token; never in production). */
export const devSinkQuerySchema = z.strictObject({
  to: z.string().min(1).optional(),
  since: isoDateTime.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export const devSinkResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.number().int().positive(),
      createdAt: isoDateTime,
      channel: z.enum(['email', 'sms']),
      to: z.string().min(1),
      subject: z.string().nullable(),
      text: z.string(),
      meta: z.record(z.string(), z.unknown()),
    }),
  ),
});
export type DevSinkQuery = z.infer<typeof devSinkQuerySchema>;
export type DevSinkResponse = z.infer<typeof devSinkResponseSchema>;

// ---- payment-checkout (signed-in payer) and payment-webhook (Stripe-Signature), M2f.5 ----------

/**
 * The app prepares the card payment with `dues_checkout_prepare` (the amount is computed in SQL) and
 * sends only the session id here. The function reads the session back with the caller's own token
 * (`dues_checkout_session`: only the account that prepared it, only while pending), asks the
 * provider for the hosted page and attaches the provider's session id. No amount is ever accepted
 * from the client. Errors: `dues.errors.providerDisabled` (409) while payments are off,
 * `dues.errors.sessionState` (409) for a session no longer waiting, `dbCore.errors.notFound` (404).
 */
export const paymentCheckoutRequestSchema = z.strictObject({
  sessionId: uuid,
  /**
   * Which prepared session: `dues` (the default, `dues_checkout_prepare`) or `donation`
   * (`donation_checkout_prepare`, read back with `donation_checkout_session`; owner, 2026-12-29).
   */
  purpose: z.enum(['dues', 'donation']).optional(),
});
/** The provider's hosted page (Stripe Checkout), or the app's own return page for the sink. */
export const paymentCheckoutResponseSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
});
export type PaymentCheckoutRequest = z.infer<typeof paymentCheckoutRequestSchema>;
export type PaymentCheckoutResponse = z.infer<typeof paymentCheckoutResponseSchema>;

/**
 * Stripe's webhook. The request is Stripe's raw event, verified by its `Stripe-Signature` header
 * before anything is parsed. 200 `{received: true}` for an applied, ignored, rejected or replayed
 * event and while payments are disabled; 400 `{received: false}` for a missing, stale or wrong
 * signature (outside the error envelope: only Stripe reads it); 5xx for a database failure, so
 * Stripe retries.
 */
export const paymentWebhookResponseSchema = z.strictObject({ received: z.boolean() });
export type PaymentWebhookResponse = z.infer<typeof paymentWebhookResponseSchema>;

/**
 * `donation-cancel` (signed-in donor, owner 2026-12-29): stops the caller's own monthly donation. The
 * function reads it with the caller's token (`donation_cancel_target`: own and active only, else 404),
 * asks the provider to cancel the subscription at once and records the cancellation
 * (`service_donation_subscription_cancel`). Errors: `dues.errors.providerDisabled` (409) while card
 * payments are off, `dbCore.errors.notFound` (404).
 */
export const donationCancelRequestSchema = z.strictObject({ subscriptionId: uuid });
export const donationCancelResponseSchema = z.strictObject({
  subscriptionId: uuid,
  state: z.literal('cancelled'),
});
export type DonationCancelRequest = z.infer<typeof donationCancelRequestSchema>;
export type DonationCancelResponse = z.infer<typeof donationCancelResponseSchema>;

// ---- application-submit (anonymous: the public membership application, M2h.11) -----------------

const shortText = (max: number) => z.string().max(max).optional();
const parentStatus = z.enum(['mason', 'senior_demolay', 'both', 'neither', 'unknown']);

/**
 * The form's fields exactly: unknown keys are refused. SQL (`service_application_submit`) checks
 * every rule; this schema only bounds the shape and the sizes.
 */
export const applicationFunctionInputSchema = z.strictObject({
  chapterId: uuid,
  submittedBy: z.enum(['applicant', 'parent']),
  firstNameEn: z.string().max(80),
  middleNameEn: shortText(80),
  lastNameEn: z.string().max(80),
  firstNameBg: shortText(80),
  lastNameBg: shortText(80),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  email: shortText(254),
  phone: shortText(40),
  addressLine: shortText(300),
  city: shortText(120),
  postalCode: shortText(20),
  schoolName: shortText(200),
  schoolGrade: shortText(40),
  interests: shortText(500),
  howHeard: shortText(200),
  parents: z
    .array(
      z.strictObject({
        name: z.string().max(200),
        relation: shortText(60),
        email: shortText(254),
        phone: shortText(40),
      }),
    )
    .max(2),
  parentConsent: z.boolean(),
  privacyAccepted: z.boolean(),
  beliefAnswer: z.string().max(500),
  sponsorNames: z.array(z.string().max(200)).max(3),
  sponsorLodge: shortText(200),
  sponsorLodgeTown: shortText(120),
  parent1Status: parentStatus.optional(),
  parent2Status: parentStatus.optional(),
  masonicRelatives: z
    .array(
      z.strictObject({
        name: z.string().max(200),
        relationship: shortText(60),
        lodge: shortText(200),
      }),
    )
    .max(20),
});
export type ApplicationFunctionInput = z.infer<typeof applicationFunctionInputSchema>;

/**
 * `token` answers a signed start time for the fill-time check; `submit` sends the form with that
 * token, the honeypot (`website`, empty for a person) and, when the project uses one, a Turnstile
 * token. Every refusal of the guard is the same `invalid` answer.
 */
export const applicationSubmitRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('token') }),
  z.strictObject({
    action: z.literal('submit'),
    token: z.string().min(1).max(200),
    website: z.string().max(200),
    language: z.enum(MESSAGE_LANGUAGES).optional(),
    turnstileToken: z.string().max(2048).optional(),
    input: applicationFunctionInputSchema,
  }),
]);
export type ApplicationSubmitRequest = z.infer<typeof applicationSubmitRequestSchema>;

export const applicationTokenResponseSchema = z.strictObject({ token: z.string().min(1).max(200) });
export const applicationSubmitResponseSchema = z.strictObject({
  reference: z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/),
});
export const applicationFunctionResponseSchema = z.union([
  applicationTokenResponseSchema,
  applicationSubmitResponseSchema,
]);
export type ApplicationTokenResponse = z.infer<typeof applicationTokenResponseSchema>;
export type ApplicationSubmitResponse = z.infer<typeof applicationSubmitResponseSchema>;

// ---- enquiry-submit (anonymous: the enquiry form of the public website, M5.3) -------------------

export const ENQUIRERS = ['young_man', 'parent', 'organisation', 'other'] as const;
export const ENQUIRY_AGE_BANDS = ['12_13', '14_17', '18_21'] as const;

/**
 * The form's fields exactly: unknown keys are refused. SQL (`service_enquiry_submit`) checks every
 * rule between fields (age band for a young man only, one way to reach the person, a parent's contact
 * for `12_13`); this schema bounds the shape and the sizes.
 */
export const enquiryInputSchema = z.strictObject({
  enquirer: z.enum(ENQUIRERS),
  ageBand: z.enum(ENQUIRY_AGE_BANDS).optional(),
  parentEmail: shortText(254),
  parentPhone: shortText(40),
  /** Absent: "I'm not sure". */
  chapterId: uuid.optional(),
  firstName: z.string().max(80),
  lastName: shortText(80),
  email: shortText(254),
  phone: shortText(40),
  message: shortText(1000),
  locale: z.enum(MESSAGE_LANGUAGES),
  privacyAccepted: z.boolean(),
});
export type EnquiryInput = z.infer<typeof enquiryInputSchema>;

/** The same two steps as `application-submit`. Every refusal of the guard is the same `invalid` answer. */
export const enquirySubmitRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('token') }),
  z.strictObject({
    action: z.literal('submit'),
    token: z.string().min(1).max(200),
    website: z.string().max(200),
    turnstileToken: z.string().max(2048).optional(),
    input: enquiryInputSchema,
  }),
]);
export type EnquirySubmitRequest = z.infer<typeof enquirySubmitRequestSchema>;

/** `under14`: whether a boy of 12 or 13 may write himself (the function's ENQUIRY_UNDER_14 setting). */
export const enquiryTokenResponseSchema = z.strictObject({
  token: z.string().min(1).max(200),
  under14: z.boolean(),
});
export const enquirySubmitResponseSchema = z.strictObject({ received: z.literal(true) });
export const enquiryFunctionResponseSchema = z.union([
  enquiryTokenResponseSchema,
  enquirySubmitResponseSchema,
]);
export type EnquiryTokenResponse = z.infer<typeof enquiryTokenResponseSchema>;

/** Request and success-response schemas per function (`dev-sink`: its query; `health` takes none). */
export const FUNCTION_CONTRACTS = {
  signup: { request: signupRequestSchema },
  'application-submit': {
    request: applicationSubmitRequestSchema,
    response: applicationFunctionResponseSchema,
  },
  'enquiry-submit': {
    request: enquirySubmitRequestSchema,
    response: enquiryFunctionResponseSchema,
  },
  'resource-download': {
    request: resourceDownloadRequestSchema,
    response: resourceDownloadResponseSchema,
  },
  'invitation-email': {
    request: invitationEmailRequestSchema,
    response: invitationEmailResponseSchema,
  },
  'claim-send': { request: claimSendRequestSchema, response: claimSendAnyResponseSchema },
  'avatar-resize': { request: avatarResizeRequestSchema, response: avatarResizeResponseSchema },
  'send-email': { request: sendEmailHookSchema, response: hookResponseSchema },
  'send-sms': { request: sendSmsHookSchema, response: hookResponseSchema },
  'send-outbox': { request: sendOutboxRequestSchema, response: sendOutboxResponseSchema },
  'push-send': { request: pushSendRequestSchema, response: pushSendResponseSchema },
  scheduled: { request: scheduledRequestSchema, response: scheduledResponseSchema },
  health: { response: healthResponseSchema },
  'dev-sink': { request: devSinkQuerySchema, response: devSinkResponseSchema },
  'payment-checkout': {
    request: paymentCheckoutRequestSchema,
    response: paymentCheckoutResponseSchema,
  },
  'payment-webhook': { response: paymentWebhookResponseSchema },
  'donation-cancel': {
    request: donationCancelRequestSchema,
    response: donationCancelResponseSchema,
  },
  'usage-session': { request: usageSessionRequestSchema, response: usageSessionResponseSchema },
  'image-scrub': { request: imageScrubRequestSchema, response: imageScrubResponseSchema },
} as const satisfies Record<FunctionName, { request?: z.ZodType; response?: z.ZodType }>;
