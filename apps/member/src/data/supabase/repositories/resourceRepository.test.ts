import { FunctionsHttpError, StorageApiError } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resourceViewSchema } from '@db/contracts/resources';

import { ApiUnavailableError, ConflictError, NotFoundError, ValidationError } from '@/data/errors';
import { deriveRequestId, idempotent, withRequestId } from '@/data/requestId';
import type { ResourceInput, ResourceSubmitInput } from '@/domain';

import { createFakeSupabase, fail } from '../testing/fakeClient';
import { CHAPTER_ID, NOW_ISO, USER_ID, contractFixture, uuid } from '../testing/fixtures';
import { createSupabaseResourceRepository } from './resourceRepository';

afterEach(() => vi.restoreAllMocks());

const RESOURCE_ID = uuid(700);
const UPLOAD_ID = uuid(701);
const PATH = `chapter/${CHAPTER_ID}/${uuid(702)}/${UPLOAD_ID}.pdf`;
const text = (en: string, bg: string = en) => ({ en, bg });

function resourceFixture(overrides: Record<string, unknown> = {}) {
  return contractFixture(resourceViewSchema, {
    id: RESOURCE_ID,
    translations: { en: { title: 'Rota', description: 'Weekly rota' } },
    translationStatus: { en: 'reviewed', bg: 'missing' },
    category: 'meetings',
    language: 'both',
    fileType: 'pdf',
    fileName: 'rota.pdf',
    fileSize: 8,
    version: '1.0',
    chapterId: CHAPTER_ID,
    visibility: 'all_members',
    status: 'active',
    uploadedBy: USER_ID,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    archivedAt: null,
    downloadCount: 0,
    uploader: { id: USER_ID, displayName: text('Uploader'), avatarUrl: `${USER_ID}/avatar/a.jpg` },
    chapterName: text('Sveta Sofia'),
    ...overrides,
  });
}

const reservation = () => ({
  uploadId: UPLOAD_ID,
  bucket: 'resources',
  path: PATH,
  expiresAt: '2026-12-21T11:00:00.000Z',
});

const INPUT: ResourceInput = {
  translations: { en: { title: 'Rota', description: 'Weekly rota' } },
  category: 'meetings',
  language: 'both',
  // Hints that the adapter must replace with what the File says.
  fileType: 'docx',
  fileName: 'wrong.docx',
  fileSize: 1,
  version: '1.0',
  chapterId: CHAPTER_ID,
  visibility: 'all_members',
};

const pdf = (name = 'Rota.PDF') => new File(['%PDF-1.4 tiny'], name, { type: '' });

describe('resources.list and get', () => {
  it('sends named arguments, drops "all" defaults, signs the uploader and loops pages', async () => {
    const page = (n: number, count: number) =>
      Array.from({ length: count }, (_, i) => resourceFixture({ id: uuid(2000 + n * 100 + i) }));
    const fake = createFakeSupabase({
      rpc: {
        list_resources: (args: Record<string, unknown>) => ({
          items: page(args.p_page as number, (args.p_page as number) < 3 ? 50 : 10),
          total: 110,
        }),
      },
    });
    const items = await createSupabaseResourceRepository(fake.deps).list({
      category: 'forms',
      language: 'all',
      search: ' rota ',
      scope: 'chapter',
      chapterId: CHAPTER_ID,
      includeArchived: true,
    });
    expect(items).toHaveLength(110);
    const calls = fake.rpcCalls('list_resources');
    expect(calls.map((c) => c.args.p_page)).toEqual([1, 2, 3]);
    expect(calls[0]?.args).toEqual({
      p_category: 'forms',
      p_search: 'rota',
      p_scope: 'chapter',
      p_chapter_id: CHAPTER_ID,
      p_include_archived: true,
      p_page: 1,
      p_page_size: 50,
    });
    expect(items[0]?.uploader.avatarUrl).toMatch(/^https:\/\/fake\.test\//);
    expect(items[0]?.translations.bg).toBeUndefined();
  });

  it('get maps a missing id to NotFoundError without calling SQL for a non-uuid', async () => {
    const fake = createFakeSupabase({ rpc: {} });
    await expect(createSupabaseResourceRepository(fake.deps).get('res-1')).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(fake.rpcCalls()).toHaveLength(0);
  });
});

describe('resources.create', () => {
  it('reserves, uploads, then creates with a derived id and the hints of the file', async () => {
    const fake = createFakeSupabase({
      rpc: { begin_resource_upload: reservation(), create_resource: resourceFixture() },
    });
    const base = uuid(77);
    const view = await withRequestId(base, () =>
      createSupabaseResourceRepository(fake.deps).create(INPUT, pdf()),
    );
    expect(view.id).toBe(RESOURCE_ID);
    expect(
      fake.calls
        .filter(
          (c) => c.kind !== 'auth' && !(c.kind === 'storage' && c.method === 'createSignedUrls'),
        )
        .map((c) => c.kind),
    ).toEqual(['rpc', 'storage', 'rpc']);
    const [begin] = fake.rpcCalls('begin_resource_upload');
    expect(begin?.args).toEqual({
      p_chapter_id: CHAPTER_ID,
      p_file_name: 'Rota.PDF',
      p_file_type: 'pdf',
      p_file_size: 13,
    });
    expect(begin?.args).not.toHaveProperty('p_request_id');
    const upload = fake.calls.find((c) => c.kind === 'storage' && c.method === 'upload');
    expect(upload).toMatchObject({ bucket: 'resources' });
    expect((upload as { args: unknown[] }).args[0]).toBe(PATH);
    expect((upload as { args: unknown[] }).args[2]).toMatchObject({
      upsert: false,
      contentType: 'application/pdf',
    });
    const [create] = fake.rpcCalls('create_resource');
    expect(create?.args.p_upload_id).toBe(UPLOAD_ID);
    expect(create?.args.p_request_id).toBe(deriveRequestId(base, 'create'));
    expect(create?.args.p_input).toMatchObject({
      fileName: 'Rota.PDF',
      fileType: 'pdf',
      fileSize: 13,
      chapterId: CHAPTER_ID,
    });
  });

  it('refuses a missing file, an unknown extension and an oversized file before any call', async () => {
    const fake = createFakeSupabase({ rpc: {} });
    const repo = createSupabaseResourceRepository(fake.deps);
    await expect(repo.create(INPUT)).rejects.toBeInstanceOf(ValidationError);
    await expect(repo.create(INPUT, new File(['x'], 'virus.exe'))).rejects.toBeInstanceOf(
      ValidationError,
    );
    const big = new File(['x'], 'big.pdf');
    Object.defineProperty(big, 'size', { value: 51 * 1024 * 1024 });
    await expect(repo.create(INPUT, big)).rejects.toMatchObject({
      fieldErrors: { file: expect.stringContaining('common.errors.fileTooLarge') as string },
    });
    expect(fake.calls).toHaveLength(0);
  });

  it('keeps the SQL keys of reservation and claim errors', async () => {
    const limit = createFakeSupabase({
      rpc: {
        begin_resource_upload: fail({
          code: 'PT409',
          message: 'resourcesDb.errors.uploadLimit',
          details: null,
          hint: null,
        }),
      },
    });
    await expect(
      createSupabaseResourceRepository(limit.deps).create(INPUT, pdf()),
    ).rejects.toBeInstanceOf(ConflictError);

    const mismatch = createFakeSupabase({
      rpc: {
        begin_resource_upload: reservation(),
        create_resource: fail({
          code: 'PT422',
          message: 'resourcesDb.errors.fileSizeMismatch',
          details: JSON.stringify({ fileSize: 'resourcesDb.errors.fileSizeMismatch' }),
          hint: null,
        }),
      },
    });
    await expect(
      createSupabaseResourceRepository(mismatch.deps).create(INPUT, pdf()),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('maps a Storage 413 to the size error and leaves the reservation alone', async () => {
    const fake = createFakeSupabase({
      rpc: { begin_resource_upload: reservation() },
      storage: { upload: () => fail(new StorageApiError('Payload too large', 413, '413')) },
    });
    await expect(
      createSupabaseResourceRepository(fake.deps).create(INPUT, pdf()),
    ).rejects.toMatchObject({
      fieldErrors: { file: expect.stringContaining('common.errors.fileTooLarge') as string },
    });
    expect(fake.rpcCalls('create_resource')).toHaveLength(0);
  });
});

describe('resources.update, archive and restore', () => {
  it('updates metadata with one audited call and no reservation', async () => {
    const fake = createFakeSupabase({ rpc: { update_resource: resourceFixture() } });
    const base = uuid(78);
    await withRequestId(base, () =>
      createSupabaseResourceRepository(fake.deps).update(RESOURCE_ID, INPUT),
    );
    expect(fake.rpcCalls().map((c) => c.name)).toEqual(['update_resource']);
    const [call] = fake.rpcCalls('update_resource');
    expect(call?.args).toMatchObject({
      p_id: RESOURCE_ID,
      p_upload_id: null,
      p_request_id: base,
    });
  });

  it('a new file is a new reservation, an upload and a derived id', async () => {
    const fake = createFakeSupabase({
      rpc: { begin_resource_upload: reservation(), update_resource: resourceFixture() },
    });
    const base = uuid(79);
    await withRequestId(base, () =>
      createSupabaseResourceRepository(fake.deps).update(
        RESOURCE_ID,
        { ...INPUT, version: '1.1' },
        pdf(),
      ),
    );
    const [call] = fake.rpcCalls('update_resource');
    expect(call?.args.p_upload_id).toBe(UPLOAD_ID);
    expect(call?.args.p_request_id).toBe(deriveRequestId(base, 'update'));
    expect(call?.args.p_input).toMatchObject({ fileName: 'Rota.PDF', fileType: 'pdf' });
  });

  it('archive and restore are audited commands that return the view', async () => {
    const fake = createFakeSupabase({
      rpc: {
        archive_resource: resourceFixture({ status: 'archived', archivedAt: NOW_ISO }),
        restore_resource: resourceFixture(),
      },
    });
    const repo = createSupabaseResourceRepository(fake.deps);
    expect((await idempotent(() => repo.archive(RESOURCE_ID))).status).toBe('archived');
    expect((await idempotent(() => repo.restore(RESOURCE_ID))).status).toBe('active');
    for (const call of [
      ...fake.rpcCalls('archive_resource'),
      ...fake.rpcCalls('restore_resource'),
    ]) {
      expect(call.args.p_request_id).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});

describe('resources.download', () => {
  const answer = {
    url: 'https://files.example/resources/x.pdf?token=t',
    fileName: 'rota.pdf',
    contentType: 'application/pdf',
    fileSize: 8,
    requestedAt: NOW_ISO,
    watermarkedFor: null,
  };

  it('calls the function with the resource id and maps the ticket', async () => {
    const fake = createFakeSupabase({
      env: { functionsEnabled: true },
      functions: { 'resource-download': () => answer },
    });
    const ticket = await createSupabaseResourceRepository(fake.deps).download(RESOURCE_ID);
    expect(fake.calls.filter((c) => c.kind === 'function')).toEqual([
      { kind: 'function', name: 'resource-download', body: { resourceId: RESOURCE_ID } },
    ]);
    expect(ticket).toEqual({
      resourceId: RESOURCE_ID,
      fileName: 'rota.pdf',
      fileSize: 8,
      requestedAt: NOW_ISO,
      watermarkedFor: null,
      simulated: false,
      url: answer.url,
    });
    expect(fake.rpcCalls('request_resource_download')).toHaveLength(0);
  });

  it('is unavailable without the function, and when the gateway answers 404', async () => {
    const off = createFakeSupabase({ env: { functionsEnabled: false } });
    await expect(
      createSupabaseResourceRepository(off.deps).download(RESOURCE_ID),
    ).rejects.toBeInstanceOf(ApiUnavailableError);
    expect(off.calls.filter((c) => c.kind === 'function')).toHaveLength(0);

    const missing = createFakeSupabase({ env: { functionsEnabled: true } });
    await expect(
      createSupabaseResourceRepository(missing.deps).download(RESOURCE_ID),
    ).rejects.toBeInstanceOf(ApiUnavailableError);
  });
});

describe('resources.readFile', () => {
  const answer = {
    url: 'https://files.example/resources/_watermarked/reader/x.pdf?token=t',
    fileName: 'rota.pdf',
    contentType: 'application/pdf',
    fileSize: 8,
    requestedAt: NOW_ISO,
    watermarkedFor: null,
  };

  function fakeWithFunction() {
    return createFakeSupabase({
      env: { functionsEnabled: true },
      functions: { 'resource-download': () => answer },
    });
  }

  it('asks the download function, then fetches only the URL it answered, without credentials', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.4').buffer;
    const fetchMock = vi.fn(() => Promise.resolve(new Response(bytes)));
    vi.stubGlobal('fetch', fetchMock);
    const fake = fakeWithFunction();
    const file = await createSupabaseResourceRepository(fake.deps).readFile(RESOURCE_ID);
    expect(fake.calls.filter((c) => c.kind === 'function')).toEqual([
      { kind: 'function', name: 'resource-download', body: { resourceId: RESOURCE_ID } },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      answer.url,
      expect.objectContaining({ credentials: 'omit' }),
    );
    expect(file.ticket.url).toBe(answer.url);
    expect(new Uint8Array(file.bytes)).toEqual(new Uint8Array(bytes));
    vi.unstubAllGlobals();
  });

  it('fetches nothing when the download is refused or unavailable', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const off = createFakeSupabase({ env: { functionsEnabled: false } });
    await expect(
      createSupabaseResourceRepository(off.deps).readFile(RESOURCE_ID),
    ).rejects.toBeInstanceOf(ApiUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('reports a failed file fetch as an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('no', { status: 403 }))),
    );
    await expect(
      createSupabaseResourceRepository(fakeWithFunction().deps).readFile(RESOURCE_ID),
    ).rejects.toMatchObject({ code: 'service_failed' });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('offline'))),
    );
    await expect(
      createSupabaseResourceRepository(fakeWithFunction().deps).readFile(RESOURCE_ID),
    ).rejects.toMatchObject({ code: 'network' });
    vi.unstubAllGlobals();
  });
});

describe('resources.submit and the server scrub (M2g.7)', () => {
  const SUBMIT: ResourceSubmitInput = {
    translations: { en: { title: 'Trip', description: 'Fictional trip photo' } },
    category: 'forms',
    language: 'both',
    version: '1.0',
    consent: true,
  };
  const imagePath = PATH.replace(/\.pdf$/, '.jpg');
  const scrubbed = { path: imagePath, width: 4, height: 3, bytes: 99, scrubbed: true };
  const jpg = () =>
    new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'trip.jpg', { type: 'image/jpeg' });
  const steps = (fake: ReturnType<typeof createFakeSupabase>) =>
    fake.calls
      .filter(
        (c) => c.kind !== 'auth' && !(c.kind === 'storage' && c.method === 'createSignedUrls'),
      )
      .map((c) =>
        c.kind === 'rpc' ? `rpc:${c.name}` : c.kind === 'function' ? `fn:${c.name}` : c.kind,
      );

  it('asks image-scrub to clean an image between the upload and the submission', async () => {
    const fake = createFakeSupabase({
      rpc: {
        begin_resource_submission: { ...reservation(), path: imagePath },
        submit_resource: resourceFixture({ status: 'pending', fileType: 'jpg' }),
      },
      functions: { 'image-scrub': () => scrubbed },
    });
    await createSupabaseResourceRepository(fake.deps).submit(SUBMIT, jpg());
    expect(steps(fake)).toEqual([
      'rpc:begin_resource_submission',
      'storage',
      'fn:image-scrub',
      'rpc:submit_resource',
    ]);
    expect(fake.calls.find((c) => c.kind === 'function')).toMatchObject({
      body: { bucket: 'resources', path: imagePath },
    });
    // The clean object is smaller: the size hint is the scrubbed size.
    expect(fake.rpcCalls('submit_resource')[0]?.args.p_input).toMatchObject({ fileSize: 99 });
  });

  it('does not call it for a document, and goes on without it when it is unavailable', async () => {
    const doc = createFakeSupabase({
      rpc: {
        begin_resource_submission: reservation(),
        submit_resource: resourceFixture({ status: 'pending' }),
      },
      functions: { 'image-scrub': () => scrubbed },
    });
    await createSupabaseResourceRepository(doc.deps).submit(SUBMIT, pdf());
    expect(steps(doc)).not.toContain('fn:image-scrub');

    const off = createFakeSupabase({
      env: { functionsEnabled: false },
      rpc: {
        begin_resource_submission: { ...reservation(), path: imagePath },
        submit_resource: resourceFixture({ status: 'pending', fileType: 'jpg' }),
      },
    });
    const view = await createSupabaseResourceRepository(off.deps).submit(SUBMIT, jpg());
    // The sweep scrubs it later; until then approval waits for the mark.
    expect(view.status).toBe('pending');
  });

  it('stops when the server cannot prove a video clean', async () => {
    const fake = createFakeSupabase({
      rpc: {
        begin_resource_submission: { ...reservation(), path: PATH.replace(/\.pdf$/, '.mp4') },
        submit_resource: resourceFixture({ status: 'pending' }),
      },
      functions: {
        'image-scrub': () =>
          fail(
            new FunctionsHttpError(
              new Response(
                JSON.stringify({
                  error: { status: 422, key: 'edgeErrors.errors.videoUnverifiable' },
                }),
                { status: 422 },
              ),
            ),
          ),
      },
    });
    const video = new File([new Uint8Array(16)], 'clip.mp4', { type: 'video/mp4' });
    const error = await createSupabaseResourceRepository(fake.deps)
      .submit(SUBMIT, video)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).fieldErrors).toEqual({
      file: 'imageScrub.videoCannotVerify',
    });
    expect(fake.rpcCalls('submit_resource')).toHaveLength(0);
  });
});
