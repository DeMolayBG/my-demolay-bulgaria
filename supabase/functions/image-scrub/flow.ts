/**
 * `POST image-scrub` (M2g.7). The server's line of defence behind the browser scrubbers of M2g.2:
 *
 * - A member sends `{ bucket: 'resources', path }` after uploading a library file to their own
 *   reservation. An image (jpeg, png, webp) is decoded, turned upright and re-encoded in its own format
 *   with nothing but its pixels (quality 85, longest side at most 4096, never enlarged); an MP4 or .mov gets the
 *   size-preserving metadata patch of `video.ts` and is proven clean by reading it again. The clean
 *   bytes replace the object under the same name, and only then is the scrub mark written, without
 *   which an image or video cannot be approved into the library.
 * - The scheduler sends `{ sweep: true }` with `x-dm-cron-key`: every image (and library MP4) older than
 *   15 minutes without a mark, in the four picture buckets, is scrubbed and marked. Avatars come from
 *   `avatar-resize` already clean: one with no metadata is only marked.
 *
 * Any failure leaves the original and no mark. The function never transcodes a video: a timed-metadata
 * track (an iPhone `mebx`, a GoPro `gpmd`) is dropped in place and its samples zeroed, and a video it
 * still cannot prove clean stays unmarked and its uploader is asked to export it again
 * (`videoUnverifiable`).
 */
import {
  imageScrubRequestSchema,
  SCRUB_BUCKETS,
  type ImageScrubRequest,
  type ImageScrubResponse,
} from '../../contracts/functions.ts';
import type { Config } from '../_shared/core/config.ts';
import { EdgeError } from '../_shared/core/errors.ts';
import { callRpc, type RpcClient } from '../_shared/core/signupCounters.ts';
import { requireCronKey, requireUser, type ClaimsVerifier } from '../_shared/deno/clients.ts';
import { allowedOrigins, loadConfig, type Env } from '../_shared/deno/env.ts';
import { handle } from '../_shared/deno/serve.ts';
import { imageSize, jpegOrientation, sniff, type ImageFormat } from '../avatar-resize/image.ts';
import { fitThumbnail, uprightAny } from '../avatar-resize/photo.ts';
import type { ScrubCodecs } from './codecs.ts';
import { containsMetadata } from './sniff.ts';
import { scrubVideoLocation } from './video.ts';

export const MAX_PIXELS = 40_000_000;
export const LONGEST_SIDE = 4096;
/** The bucket caps (`resources` holds images up to 25 MiB and videos up to 50 MiB). */
export const BUCKET_LIMITS: Record<(typeof SCRUB_BUCKETS)[number], number> = {
  avatars: 2 * 1024 * 1024,
  'post-photos': 3 * 1024 * 1024,
  'event-images': 2 * 1024 * 1024,
  resources: 50 * 1024 * 1024,
};
export const SWEEP_MIN_AGE = '15 minutes';
export const SWEEP_LIMIT = 25;
/** A sweep stops taking new objects after this long; the next run continues. */
export const SWEEP_BUDGET_MS = 100_000;

type VideoFormat = 'mp4' | 'mov';

const EXTENSIONS: Record<string, ImageFormat | VideoFormat> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  mp4: 'mp4',
  mov: 'mov',
};
const CONTENT_TYPES: Record<ImageFormat | VideoFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

type Answer<T> = PromiseLike<{ data: T | null; error: unknown }>;

export interface ScrubBucketApi {
  download(path: string): Answer<Blob>;
  upload(
    path: string,
    body: Uint8Array,
    options: { contentType: string; upsert: boolean },
  ): Answer<unknown>;
}

export interface ScrubService extends RpcClient {
  storage: { from(bucket: string): ScrubBucketApi };
}

export interface ImageScrubDeps {
  service: () => ScrubService;
  verify: ClaimsVerifier;
  codecs: ScrubCodecs;
  now?: () => number;
  write?: (line: string) => void;
}

interface Clean {
  bytes: Uint8Array;
  width: number;
  height: number;
  contentType: string;
}

const unreadable = () => new EdgeError('edgeErrors.errors.imageUnreadable', 422);

/** The clean bytes of one object, or a refusal. Nothing is stored here. */
export async function scrubBytes(
  bucket: string,
  path: string,
  bytes: Uint8Array,
  codecs: ScrubCodecs,
): Promise<Clean | null> {
  const declared = EXTENSIONS[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
  if (!declared) throw new EdgeError('edgeErrors.errors.imageUnsupported', 415);

  if (declared === 'mp4' || declared === 'mov') {
    if (bucket !== 'resources') throw new EdgeError('edgeErrors.errors.imageUnsupported', 415);
    // An MP4 or QuickTime file starts with its `ftyp` box.
    if (String.fromCharCode(...bytes.subarray(4, 8)) !== 'ftyp') throw unreadable();
    // HEVC in QuickTime (an iPhone video) is cleaned here, not on the phone (owner answer 2026-12-28).
    const result = await scrubVideoLocation(new Blob([bytes.slice()]), { hevc: true });
    if (!result.ok) {
      throw result.reason === 'unsupported'
        ? unreadable()
        : new EdgeError('edgeErrors.errors.videoUnverifiable', 422);
    }
    return {
      bytes: new Uint8Array(await result.blob.arrayBuffer()),
      width: 0,
      height: 0,
      contentType: CONTENT_TYPES[declared],
    };
  }

  const format = sniff(bytes);
  // A text file with a picture's name, or a png called .jpg.
  if (!format || format !== declared) throw unreadable();
  const size = imageSize(bytes, format);
  if (!size) throw unreadable();
  // Before any decoder call: a small file can describe a picture that would fill the memory.
  if (size.width * size.height > MAX_PIXELS) {
    throw new EdgeError('edgeErrors.errors.imageTooLarge', 413);
  }
  const orientation = format === 'jpeg' ? jpegOrientation(bytes) : 1;
  if (bucket === 'avatars' && orientation === 1) {
    // `avatar-resize` wrote it from pixels only; one that still carries metadata is not its own.
    const found = containsMetadata(bytes);
    if (!found.exif && !found.gps && !found.xmp) return null;
  }
  let picture;
  try {
    const decoded = await codecs.decode(format, bytes);
    picture = uprightAny(fitThumbnail(decoded, LONGEST_SIDE), orientation);
  } catch {
    throw unreadable();
  }
  return {
    bytes: await codecs.encode(format, picture),
    width: picture.width,
    height: picture.height,
    contentType: CONTENT_TYPES[format],
  };
}

/** Download, scrub, replace under the same name, then mark. Returns the clean size. */
async function scrubObject(
  service: ScrubService,
  codecs: ScrubCodecs,
  bucketName: (typeof SCRUB_BUCKETS)[number],
  path: string,
): Promise<{ width: number; height: number; bytes: number }> {
  const bucket = service.storage.from(bucketName);
  const original = await bucket.download(path);
  if (original.error || !original.data) throw new EdgeError('edgeErrors.errors.fileMissing', 404);
  if (original.data.size > BUCKET_LIMITS[bucketName]) {
    throw new EdgeError('edgeErrors.errors.imageTooLarge', 413);
  }
  const bytes = new Uint8Array(await original.data.arrayBuffer());
  const clean = await scrubBytes(bucketName, path, bytes, codecs);
  if (clean) {
    const stored = await bucket.upload(path, clean.bytes, {
      contentType: clean.contentType,
      upsert: true,
    });
    // The original stays, and with no mark the item cannot be approved; the sweep tries again.
    if (stored.error) throw new EdgeError('edgeErrors.errors.serverError', 500);
  }
  await callRpc(service, 'service_image_scrub_mark', { p_bucket: bucketName, p_name: path });
  return clean
    ? { width: clean.width, height: clean.height, bytes: clean.bytes.byteLength }
    : { width: 0, height: 0, bytes: bytes.byteLength };
}

type Log = {
  warn(message: string, fields?: Record<string, unknown>): void;
  info?(message: string, fields?: Record<string, unknown>): void;
};

async function sweep(
  service: ScrubService,
  codecs: ScrubCodecs,
  now: () => number,
  log: Log,
): Promise<{ swept: number; failed: number }> {
  const started = now();
  let swept = 0;
  let failed = 0;
  for (const bucket of SCRUB_BUCKETS) {
    const waiting = (await callRpc(service, 'service_images_unscrubbed', {
      p_bucket: bucket,
      p_min_age: SWEEP_MIN_AGE,
      p_limit: SWEEP_LIMIT,
    })) as Array<{ name?: unknown }> | null;
    for (const item of waiting ?? []) {
      if (now() - started > SWEEP_BUDGET_MS) return { swept, failed };
      if (typeof item.name !== 'string') continue;
      try {
        await scrubObject(service, codecs, bucket, item.name);
        swept += 1;
      } catch (error) {
        // Left unmarked: counted here and tried again by the next run, at most three times in all
        // (`service_image_scrub_failed`); then it waits for a system administrator. No name in the log.
        failed += 1;
        const key = error instanceof EdgeError ? error.key : 'unknown';
        log.warn('scrub_failed', { bucket, error: key });
        try {
          await callRpc(service, 'service_image_scrub_failed', {
            p_bucket: bucket,
            p_name: item.name,
            p_error: key,
          });
        } catch {
          // Best effort: an unrecorded failure is only retried once more than it would be.
          log.warn('scrub_failure_not_recorded', { bucket });
        }
      }
    }
  }
  return { swept, failed };
}

export function imageScrubHandler(env: Env, deps: ImageScrubDeps) {
  const now = deps.now ?? Date.now;
  return handle<ImageScrubRequest>(
    {
      name: 'image-scrub',
      methods: ['POST'],
      origins: allowedOrigins(env),
      schema: imageScrubRequestSchema,
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, body, log }): Promise<ImageScrubResponse> => {
      let config: Config;
      let service: ScrubService;
      if ('sweep' in body) {
        try {
          config = loadConfig(env);
        } catch {
          log.error('configuration_invalid');
          throw new EdgeError('edgeErrors.errors.notConfigured', 503);
        }
        requireCronKey(req, config, { allowScheduler: true });
        service = deps.service();
        const result = await sweep(service, deps.codecs, now, log);
        log.info('sweep_done', result);
        return result;
      }

      const { userId } = await requireUser(req, deps.verify);
      try {
        service = deps.service();
      } catch {
        log.error('configuration_invalid');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      const reservation = (await callRpc(service, 'service_resource_upload_scrubbable', {
        p_user: userId,
        p_path: body.path,
      })) as { allowed?: unknown } | null;
      if (reservation?.allowed !== true) throw new EdgeError('edgeErrors.errors.forbidden', 403);
      const result = await scrubObject(service, deps.codecs, body.bucket, body.path);
      return { path: body.path, ...result, scrubbed: true };
    },
  );
}
