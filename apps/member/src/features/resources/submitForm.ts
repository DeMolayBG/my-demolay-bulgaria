import { LIBRARY_FILE_TYPES, type LibraryFileType } from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import { libraryKindOf } from '@/domain/rules/resources';
import { ImageScrubError, scrubImage } from '@/lib/imageScrub';
import { scrubVideoLocation } from '@/lib/videoScrub';

/**
 * The member submission rules of the dialog (M2g.5): accepted types, the size limits of
 * Decision 4 (from DB_LIMITS, the same values SQL reads from app.limits) and the device-side
 * scrub of pictures and videos before upload. The server checks all of it again.
 */

const MIB = 1024 * 1024;

export const SUBMIT_ACCEPT = [
  '.pdf',
  '.docx',
  '.xlsx',
  '.pptx',
  '.txt',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  '.mov',
  'video/quicktime',
].join(',');

/** The library type of a file name (jpeg counts as jpg); null when members may not send it. */
export function submitFileTypeOf(fileName: string): LibraryFileType | null {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return null;
  const extension = fileName.slice(dot + 1).toLowerCase();
  const type = extension === 'jpeg' ? 'jpg' : extension;
  return (LIBRARY_FILE_TYPES as readonly string[]).includes(type)
    ? (type as LibraryFileType)
    : null;
}

/** The largest size of a member file of this type, in bytes. */
export function submitMaxBytes(fileType: LibraryFileType): number {
  const kind = libraryKindOf(fileType);
  const mib =
    kind === 'image'
      ? DB_LIMITS.LIBRARY_IMAGE_MAX_MIB
      : kind === 'video'
        ? DB_LIMITS.LIBRARY_VIDEO_MAX_MIB
        : DB_LIMITS.LIBRARY_DOC_MAX_MIB;
  return mib * MIB;
}

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type PreparedFile = { ok: true; file: File } | { ok: false; errorKey: string };

/**
 * Checks the type and size, then scrubs: a picture is re-encoded without metadata (its name keeps
 * the stem and takes the extension of the result), a video loses its location boxes in place.
 */
export async function prepareSubmitFile(file: File): Promise<PreparedFile> {
  const type = submitFileTypeOf(file.name);
  if (!type) return { ok: false, errorKey: 'libraryDb.errors.typeNotAllowed' };
  if (file.size > submitMaxBytes(type)) return { ok: false, errorKey: 'libraryDb.errors.tooLarge' };
  const kind = libraryKindOf(type);
  if (kind === 'image') {
    try {
      const scrubbed = await scrubImage(file);
      const stem = file.name.slice(0, file.name.lastIndexOf('.'));
      const name = `${stem}.${EXTENSION[scrubbed.type] ?? type}`;
      if (scrubbed.blob.size > submitMaxBytes(type)) {
        return { ok: false, errorKey: 'libraryDb.errors.tooLarge' };
      }
      return { ok: true, file: new File([scrubbed.blob], name, { type: scrubbed.type }) };
    } catch (caught) {
      if (caught instanceof ImageScrubError)
        return { ok: false, errorKey: `imageScrub.${caught.reason}` };
      return { ok: false, errorKey: 'library.errors.imageUnreadable' };
    }
  }
  if (kind === 'video') {
    const contentType = type === 'mov' ? 'video/quicktime' : 'video/mp4';
    const result = await scrubVideoLocation(file);
    // An iPhone video (QuickTime with HEVC) is cleaned on the server, not here (owner answer
    // 2026-12-28): it is sent unchanged and image-scrub patches it before it can be approved.
    if (!result.ok && result.reason === 'serverOnly') {
      return { ok: true, file: new File([file], file.name, { type: contentType }) };
    }
    if (!result.ok) {
      return {
        ok: false,
        errorKey:
          result.reason === 'tooLarge'
            ? 'imageScrub.videoTooLarge'
            : result.reason === 'unsupported'
              ? 'imageScrub.videoUnsupported'
              : 'library.errors.videoLocation',
      };
    }
    return { ok: true, file: new File([result.blob], file.name, { type: contentType }) };
  }
  return { ok: true, file };
}
