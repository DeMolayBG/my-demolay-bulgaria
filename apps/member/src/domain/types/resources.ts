import type {
  FileType,
  ID,
  ISODateTime,
  Locale,
  LocalizedText,
  PersonRef,
  Translations,
} from './common';
import type { TranslationState } from './translations';

export const RESOURCE_CATEGORIES = [
  'new_members',
  'meetings',
  'events',
  'policies',
  'leadership',
  'rituals',
  'forms',
  'branding',
  /** A chapter's own by-laws (hardening 2026-12-29): submitted by holders of chapter.setup.answer. */
  'bylaws',
  /** The parents' section of the library (M2g.3): parents submit here only. */
  'parents',
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

/** Language of the underlying file. */
export const RESOURCE_LANGUAGES = ['en', 'bg', 'both'] as const;
export type ResourceLanguage = (typeof RESOURCE_LANGUAGES)[number];

/** `pending` and `rejected` are member submissions under review (M2g.3). */
export const RESOURCE_STATUSES = ['active', 'archived', 'pending', 'rejected'] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

/** `parents`: the parents' section, read by every holder of parents.read (M2g.3). */
export const RESOURCE_VISIBILITIES = ['all_members', 'leadership', 'parents'] as const;
export type ResourceVisibility = (typeof RESOURCE_VISIBILITIES)[number];

export interface ResourceTranslation {
  title: string;
  description: string;
}

/** Resource metadata only — no real files exist in the prototype. */
export interface Resource {
  id: ID;
  translations: Translations<ResourceTranslation>;
  translationStatus: Record<Locale, TranslationState>;
  category: ResourceCategory;
  language: ResourceLanguage;
  fileType: FileType;
  fileName: string;
  /** Bytes. */
  fileSize: number;
  /** e.g. "1.2" */
  version: string;
  /** Owning chapter; null = national resource. */
  chapterId: ID | null;
  visibility: ResourceVisibility;
  status: ResourceStatus;
  uploadedBy: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  archivedAt: ISODateTime | null;
  downloadCount: number;
}

export interface ResourceView extends Resource {
  uploader: PersonRef;
  chapterName: LocalizedText | null;
}

export interface ResourceListQuery {
  category?: ResourceCategory | 'all';
  language?: ResourceLanguage | 'all';
  search?: string;
  scope?: 'all' | 'national' | 'chapter';
  /** Omit for all chapters. */
  chapterId?: ID;
  includeArchived?: boolean;
}

export interface ResourceInput {
  translations: Translations<ResourceTranslation>;
  category: ResourceCategory;
  language: ResourceLanguage;
  fileType: FileType;
  fileName: string;
  fileSize: number;
  version: string;
  chapterId: ID | null;
  visibility: ResourceVisibility;
}

/**
 * Result of a download request. The mock answers `simulated: true` with no `url` (nothing is
 * transferred); the Supabase adapter answers `simulated: false` with a short-lived signed `url`.
 */
export interface DownloadTicket {
  resourceId: ID;
  fileName: string;
  fileSize: number;
  simulated: boolean;
  /** A signed URL valid for about a minute; null for a simulated download. */
  url: string | null;
  requestedAt: ISODateTime;
  /** Rituals only: the reader the file is watermarked for; null otherwise. */
  watermarkedFor: LocalizedText | null;
}

/** The review state of a member submission (M2g.3): a withdrawn item is `rejected` in `status`. */
export const REVIEW_STATES = ['pending', 'approved', 'rejected', 'withdrawn'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** Categories a member may submit into (Decision 5); a parent submits into `parents` only. */
export const LIBRARY_MEMBER_CATEGORIES = ['events', 'forms', 'new_members', 'meetings'] as const;

/** The category of a chapter's by-laws: only holders of `chapter.setup.answer` submit into it. */
export const LIBRARY_BYLAWS_CATEGORY = 'bylaws' as const;

/** File types a member may submit (Decision 5): no svg and no zip. */
export const LIBRARY_FILE_TYPES = [
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'txt',
  'png',
  'jpg',
  'webp',
  'mp4',
  'mov',
] as const;
export type LibraryFileType = (typeof LIBRARY_FILE_TYPES)[number];

/** A member submission: what the uploader sends (the file comes with it, the chapter is the server's). */
export interface ResourceSubmitInput {
  translations: Translations<ResourceTranslation>;
  category: ResourceCategory;
  language: ResourceLanguage;
  version: string;
  /** The consent tick for an image or a video (Decision 8). */
  consent: boolean;
}

/** One submission as its uploader and its approvers read it (`list_my_submissions`). */
export interface LibrarySubmission {
  resource: ResourceView;
  state: ReviewState;
  /** The reason of a rejection; only the uploader and the approvers read it. */
  reason: string | null;
  submittedAt: ISODateTime;
  decidedAt: ISODateTime | null;
}
