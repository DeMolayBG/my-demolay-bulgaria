import { z } from 'zod';

import { resourceViewSchema } from './resources';

/**
 * Library submission contracts (M2g.3, written against `20260101960130_library_write_rpcs.sql` and
 * `20260101960150_library_scrub_marks.sql`). `submit_resource`, `withdraw_resource`, `approve_resource` and
 * `reject_resource` return the ResourceView of `./resources` (its `status` is `pending`, `active` or
 * `rejected`; a withdrawn item is `rejected` with the state `withdrawn` in the lists below). The reason of a
 * rejection is only in `list_my_submissions`, never in a notification.
 */
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

export const LIBRARY_SUBMISSION_STATES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;

/** `begin_resource_submission`: the same reservation shape as `begin_resource_upload`. */
export const libraryUploadSchema = z.strictObject({
  uploadId: z.uuid(),
  bucket: z.literal('resources'),
  path: z.string().min(1),
  expiresAt: iso,
});

export const librarySubmissionSchema = z.strictObject({
  resource: resourceViewSchema,
  state: z.enum(LIBRARY_SUBMISSION_STATES),
  reason: z.string().nullable(),
  submittedAt: iso,
  decidedAt: iso.nullable(),
});

/** `list_my_submissions`: the caller's own, newest first, at most 100. */
export const myLibrarySubmissionsSchema = z.strictObject({
  items: z.array(librarySubmissionSchema),
});

/** `list_pending_resources`: the approver's queue, oldest first, at most 100 items; `total` counts all. */
export const pendingLibrarySchema = z.strictObject({
  items: z.array(librarySubmissionSchema),
  total: z.number().int().nonnegative(),
});

/** `service_images_unscrubbed` (the scrub sweep). */
export const unscrubbedObjectsSchema = z.array(
  z.strictObject({ bucket: z.string(), name: z.string(), createdAt: iso }),
);

/** `service_library_expired_objects` (the sweep deletes these files 30 days after the decision). */
export const expiredLibraryObjectsSchema = z.array(
  z.strictObject({ resourceId: z.uuid(), bucket: z.string(), path: z.string() }),
);

/** `image_scrub_stuck` (system administrators): objects the scrub sweep gave up on after three failures. */
export const imageScrubStuckSchema = z.array(
  z.strictObject({
    bucket: z.string(),
    name: z.string(),
    attempts: z.number().int().positive(),
    lastError: z.string(),
    firstFailedAt: iso,
    lastFailedAt: iso,
  }),
);
