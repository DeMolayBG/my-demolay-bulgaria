import type {
  DownloadTicket,
  ID,
  LibrarySubmission,
  ResourceInput,
  ResourceListQuery,
  ResourceSubmitInput,
  ResourceView,
} from '@/domain';

/** A file read in the app: the ticket the download flow answered, and the bytes it points at. */
export interface ResourceFile {
  ticket: DownloadTicket;
  bytes: ArrayBuffer;
}

/** Resource library: metadata, files (uploaded through Storage) and downloads. */
export interface ResourceRepository {
  /** GET /api/v1/resources?category=&language=&search=&scope=&chapter_id=&include_archived= */
  list(query?: ResourceListQuery): Promise<ResourceView[]>;

  /** GET /api/v1/resources/{resource_id} */
  get(resourceId: ID): Promise<ResourceView>;

  /**
   * POST /api/v1/resources. The Supabase adapter reserves an upload, stores `file` and creates the
   * resource (its name, type and size come from the file); the mock accepts and ignores `file`.
   * Category `rituals` needs national upload rights (`canUploadResource(subject, null)`),
   * otherwise `permission_denied` / `resource.upload`.
   */
  create(input: ResourceInput, file?: File): Promise<ResourceView>;

  /**
   * PUT /api/v1/resources/{resource_id} — metadata, category, language …
   * An archived resource cannot be updated (`invalid_transition`); re-categorising to `rituals`
   * needs national upload rights, as in `create`. A new `file` is a new version (the version must change).
   */
  update(resourceId: ID, input: ResourceInput, file?: File): Promise<ResourceView>;

  /** POST /api/v1/resources/{resource_id}/archive */
  archive(resourceId: ID): Promise<ResourceView>;

  /** POST /api/v1/resources/{resource_id}/restore */
  restore(resourceId: ID): Promise<ResourceView>;

  /**
   * Asks for a download. Production: the `resource-download` function answers a signed URL (and
   * counts the download); without the function this throws `ApiUnavailableError`. The mock answers a
   * simulated ticket. Downloading a ritual writes an audit entry and the ticket carries
   * `watermarkedFor` (the downloader); other categories are not audited.
   */
  download(resourceId: ID): Promise<DownloadTicket>;

  /**
   * Reads a file inside the app. It asks for the same ticket as `download` (the same decision, the
   * same count, the same ritual audit entry and watermark) and then fetches the bytes behind the
   * ticket. Nothing is stored: the caller holds the bytes in memory only. The mock answers a
   * generated demo document.
   */
  readFile(resourceId: ID): Promise<ResourceFile>;

  /**
   * A member submission (M2g.3, `resource.submit`): the file goes to the library as `pending` until
   * an approver decides. The server picks the chapter (the caller's own; the parents' section for a
   * parent). Refusals: `libraryDb.errors.typeNotAllowed`, `tooLarge`, `categoryNotAllowed`,
   * `consentRequired`, `tooManyPending`. The caller scrubs an image or a video before passing it.
   */
  submit(input: ResourceSubmitInput, file: File): Promise<ResourceView>;

  /** The uploader takes a pending submission back (`libraryDb.errors.invalidState` otherwise). */
  withdraw(resourceId: ID): Promise<ResourceView>;

  /** An approver of the scope activates a pending item (never their own; images need the scrub mark). */
  approve(resourceId: ID): Promise<ResourceView>;

  /** An approver refuses a pending item with a reason of 5 to 300 characters (the uploader reads it). */
  reject(resourceId: ID, reason: string): Promise<ResourceView>;

  /** The caller's own submissions in every state, newest first, at most 100. */
  listMine(): Promise<LibrarySubmission[]>;

  /** The approver's queue: pending items of their scope, oldest first, at most 100. */
  listPending(chapterId?: ID | null): Promise<{ items: LibrarySubmission[]; total: number }>;
}
