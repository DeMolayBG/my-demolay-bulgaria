import { assert, assertEquals } from '@std/assert';

import { imageScrubResponseSchema } from '../../contracts/functions.ts';
import { halves, jpeg, png, webp, withExif } from '../avatar-resize/fixtures/generate.ts';
import { imageSize, jpegOrientation, sniff } from '../avatar-resize/image.ts';
import { scrubCodecs, type ScrubCodecs } from './codecs.ts';
import { imageScrubHandler, MAX_PIXELS, scrubBytes, type ScrubBucketApi } from './flow.ts';
import { containsMetadata } from './sniff.ts';

const ENV = {
  DM_ENV: 'local',
  APP_ORIGINS: 'http://localhost:5010',
  CODE_HMAC_PEPPER: 'test-pepper',
  CRON_SECRET: 'test-cron-secret',
  SCHEDULER_KEY: 'test-scheduler-key',
};
const USER = '33333333-3333-4333-8333-333333333333';
const PATH = 'chapter/c0a00000-0000-4000-8000-000000000001/r1/u1';

// ---- fixtures, built at run time with a fictional position and camera ---------------------------

const enc = (text: string) => new TextEncoder().encode(text);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
const u32be = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const u32le = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);

const XMP = enc(
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description exif:GPSLatitude="0,0.0N" tiff:Make="Fictional Camera Co."/></x:xmpmeta>',
);

/** The TIFF block (orientation and a GPS directory) of the avatar fixtures' EXIF segment. */
async function exifTiff(): Promise<Uint8Array> {
  const file = withExif(await jpeg(halves(8, 8)), 1);
  return file.slice(2 + 4 + 6, 2 + 4 + 6 + 104);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
const pngChunk = (type: string, data: Uint8Array) =>
  concat(u32be(data.length), enc(type), data, u32be(crc32(concat(enc(type), data))));

/** A PNG with an eXIf chunk and an XMP iTXt chunk after IHDR. */
async function pngWithMetadata(): Promise<Uint8Array> {
  const file = await png(halves(64, 48));
  const afterHeader = 8 + 25;
  return concat(
    file.subarray(0, afterHeader),
    pngChunk('eXIf', await exifTiff()),
    pngChunk('iTXt', concat(enc('XML:com.adobe.xmp'), new Uint8Array([0, 0, 0, 0, 0]), XMP)),
    file.subarray(afterHeader),
  );
}

/** A simple WebP turned into an extended one with EXIF and XMP chunks. */
async function webpWithMetadata(): Promise<Uint8Array> {
  const file = await webp(halves(64, 48));
  const image = file.subarray(12);
  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x08 | 0x04; // EXIF and XMP present
  vp8x.set([63, 0, 0, 47, 0, 0], 4); // canvas 64 x 48, minus one, 24-bit little endian
  const riffChunk = (type: string, data: Uint8Array) =>
    concat(
      enc(type),
      u32le(data.length),
      data,
      data.length % 2 ? new Uint8Array(1) : new Uint8Array(),
    );
  const body = concat(
    enc('WEBP'),
    riffChunk('VP8X', vp8x),
    image,
    riffChunk('EXIF', await exifTiff()),
    riffChunk('XMP ', XMP),
  );
  return concat(enc('RIFF'), u32le(body.length), body);
}

/** A PNG header that claims 8000 x 6000 pixels (48 MP), with no picture behind it. */
function hugePng(): Uint8Array {
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, 8000);
  new DataView(header.buffer).setUint32(4, 6000);
  header.set([8, 6, 0, 0, 0], 8);
  return concat(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
  );
}

/** Box types are four latin-1 bytes (`©xyz` starts with 0xa9). */
const fourcc = (type: string) => new Uint8Array([...type].map((c) => c.charCodeAt(0)));
const box = (type: string, ...payload: Uint8Array[]) => {
  const body = concat(...payload);
  return concat(u32be(8 + body.length), fourcc(type), body);
};
/**
 * An MP4 box tree with a fictional ©xyz, loci and camera (©mak, ©mod) under moov/udta, or a gpmd
 * track and nothing else (no video left once it is dropped); `iphone` makes it a QuickTime file with
 * HEVC. The timed-metadata tracks that are dropped are tested in `video.deno.test.ts`.
 */
function mp4(options: { location?: boolean; gpmd?: boolean; iphone?: boolean } = {}): Uint8Array {
  const brand = options.iphone ? 'qt  ' : 'isom';
  const ftyp = box('ftyp', enc(brand), u32be(0), enc(`${brand}mp41`));
  const stsd = box(
    'stsd',
    u32be(0),
    u32be(1),
    box(options.gpmd ? 'gpmd' : options.iphone ? 'hvc1' : 'avc1', new Uint8Array(8)),
  );
  // The handler type follows the version and flags and a pre-defined zero.
  const hdlr = box(
    'hdlr',
    u32be(0),
    u32be(0),
    enc(options.gpmd ? 'meta' : 'vide'),
    new Uint8Array(13),
  );
  const trak = box('trak', box('mdia', hdlr, box('minf', box('stbl', stsd))));
  const udta = options.location
    ? box(
        'udta',
        box('\u00a9xyz', enc('+00.0000+000.0000/')),
        box('loci', u32be(0), enc('Nowhere')),
        box('\u00a9mak', enc('Fictional Camera Co.')),
        box('\u00a9mod', enc('Imaginary One')),
      )
    : box('udta');
  const moov = box('moov', box('mvhd', new Uint8Array(100)), trak, udta);
  return concat(ftyp, moov, box('mdat', enc('fictional media bytes, never read')));
}

// ---- the world ------------------------------------------------------------------------------------

interface Options {
  file?: Uint8Array | null;
  allowed?: boolean;
  uploadFails?: boolean;
  waiting?: Record<string, Array<{ name: string }>>;
  files?: Record<string, Uint8Array>;
  failureRecordFails?: boolean;
}

function world(options: Options = {}) {
  const order: string[] = [];
  const lines: string[] = [];
  const uploads = new Map<string, { bytes: Uint8Array; contentType: string; upsert: boolean }>();
  const marks: Array<Record<string, unknown>> = [];
  const failures: Array<Record<string, unknown>> = [];
  let decodes = 0;
  const codecs: ScrubCodecs = {
    decode(format, bytes) {
      decodes += 1;
      return scrubCodecs.decode(format, bytes);
    },
    encode: (format, raster) => scrubCodecs.encode(format, raster),
  };
  const bucket = (name: string): ScrubBucketApi => ({
    download(path) {
      order.push(`download:${name}:${path}`);
      const file = options.files?.[`${name}/${path}`] ?? options.file;
      return Promise.resolve(
        file
          ? { data: new Blob([file.slice()]), error: null }
          : { data: null, error: { message: 'not found' } },
      );
    },
    upload(path, bytes, { contentType, upsert }) {
      order.push(`upload:${name}:${path}`);
      if (options.uploadFails) return Promise.resolve({ data: null, error: { message: 'no' } });
      uploads.set(`${name}/${path}`, { bytes, contentType, upsert });
      return Promise.resolve({ data: {}, error: null });
    },
  });
  const handler = imageScrubHandler(ENV, {
    service: () => ({
      storage: { from: bucket },
      rpc(fn, args) {
        order.push(`rpc:${fn}`);
        if (fn === 'service_resource_upload_scrubbable') {
          const allowed = options.allowed !== false && args.p_user === USER;
          return Promise.resolve({ data: { allowed }, error: null });
        }
        if (fn === 'service_image_scrub_mark') {
          marks.push(args);
          return Promise.resolve({ data: null, error: null });
        }
        if (fn === 'service_image_scrub_failed') {
          if (options.failureRecordFails) {
            return Promise.resolve({ data: null, error: { code: 'PT500', message: fn } });
          }
          failures.push(args);
          return Promise.resolve({ data: failures.length, error: null });
        }
        if (fn === 'service_images_unscrubbed') {
          return Promise.resolve({
            data: options.waiting?.[String(args.p_bucket)] ?? [],
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: { code: 'PT404', message: fn } });
      },
    }),
    codecs,
    verify: () => Promise.resolve({ sub: USER, role: 'authenticated' }),
    write: (line) => lines.push(line),
  });
  const call = async (body: unknown, headers: Record<string, string> = {}) => {
    const response = await handler(
      new Request('http://localhost/image-scrub', {
        method: 'POST',
        headers: { authorization: 'Bearer secret-jwt', ...headers },
        body: JSON.stringify(body),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  return { call, order, uploads, marks, failures, lines, decodes: () => decodes };
}

const clean = (bytes: Uint8Array) => {
  const found = containsMetadata(bytes);
  return !found.exif && !found.gps && !found.xmp;
};

// ---- members ---------------------------------------------------------------------------------------

for (const [ext, make, format] of [
  ['jpg', async () => withExif(await jpeg(halves(64, 48)), 1), 'jpeg'],
  ['png', pngWithMetadata, 'png'],
  ['webp', webpWithMetadata, 'webp'],
] as const) {
  Deno.test(
    `a library ${ext} loses its EXIF, GPS and XMP and keeps its name and type`,
    async () => {
      const file = await make();
      const found = containsMetadata(file);
      assert(found.exif && found.gps, 'the fixture carries a position');
      const w = world({ file });
      const path = `${PATH}.${ext}`;
      const { status, body } = await w.call({ bucket: 'resources', path });
      assertEquals(status, 200, JSON.stringify(body));
      const answer = imageScrubResponseSchema.parse(body);
      const stored = w.uploads.get(`resources/${path}`)!;
      assertEquals(answer, {
        path,
        width: 64,
        height: 48,
        bytes: stored.bytes.length,
        scrubbed: true,
      });
      assertEquals([sniff(stored.bytes), stored.upsert], [format, true]);
      assert(clean(stored.bytes), 'no metadata is left');
      assert(!new TextDecoder('latin1').decode(stored.bytes).includes('Fictional Camera'));
      // Asked whose path it is first; the mark is written only after the clean bytes are stored.
      assertEquals(w.order, [
        'rpc:service_resource_upload_scrubbable',
        `download:resources:${path}`,
        `upload:resources:${path}`,
        'rpc:service_image_scrub_mark',
      ]);
      assertEquals(w.marks, [{ p_bucket: 'resources', p_name: path }]);
    },
  );
}

Deno.test('orientation 6 is applied', async () => {
  const file = withExif(await jpeg(halves(64, 48)), 6);
  assertEquals(jpegOrientation(file), 6);
  const w = world({ file });
  const { status, body } = await w.call({ bucket: 'resources', path: `${PATH}.jpg` });
  assertEquals(status, 200, JSON.stringify(body));
  assertEquals([body.width, body.height], [48, 64]);
  const stored = w.uploads.get(`resources/${PATH}.jpg`)!;
  assertEquals(imageSize(stored.bytes, 'jpeg'), { width: 48, height: 64 });
  assertEquals(jpegOrientation(stored.bytes), 1);
});

Deno.test('a picture over 40 megapixels is refused before any decoder call', async () => {
  assert(8000 * 6000 > MAX_PIXELS);
  const w = world({ file: hugePng() });
  const { status } = await w.call({ bucket: 'resources', path: `${PATH}.png` });
  assertEquals(status, 413);
  assertEquals(w.decodes(), 0);
  assertEquals(w.marks, []);
});

Deno.test(
  'a corrupt file, a wrong extension and a text file named .jpg are refused, unmarked',
  async () => {
    const png = await pngWithMetadata();
    for (const [file, path, expected] of [
      [enc('just some text, not a picture'), `${PATH}.jpg`, 422],
      [png, `${PATH}.jpg`, 422],
      [concat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), new Uint8Array(40)), `${PATH}.jpg`, 422],
      [png, `${PATH}.gif`, 415],
    ] as const) {
      const w = world({ file });
      const { status } = await w.call({ bucket: 'resources', path });
      assertEquals(status, expected, path);
      assertEquals([w.uploads.size, w.marks.length], [0, 0]);
    }
  },
);

Deno.test("a path that is not the caller's reservation is refused before it is read", async () => {
  const w = world({ file: await pngWithMetadata(), allowed: false });
  const { status } = await w.call({ bucket: 'resources', path: `${PATH}.png` });
  assertEquals(status, 403);
  assertEquals(w.order, ['rpc:service_resource_upload_scrubbable']);
});

Deno.test('a member may not name another bucket, and an anonymous call is refused', async () => {
  const w = world({ file: await pngWithMetadata() });
  assertEquals((await w.call({ bucket: 'avatars', path: `${USER}/avatar/x.png` })).status, 422);
  assertEquals((await w.call({ sweep: true })).status, 401);
  assertEquals(w.order, []);
});

Deno.test('a failed upload leaves the original and no mark', async () => {
  const w = world({ file: await pngWithMetadata(), uploadFails: true });
  const { status } = await w.call({ bucket: 'resources', path: `${PATH}.png` });
  assertEquals(status, 500);
  assertEquals(w.marks, []);
});

Deno.test('an MP4 loses its location with the same length and the same media bytes', async () => {
  const file = mp4({ location: true });
  const w = world({ file });
  const path = `${PATH}.mp4`;
  const { status, body } = await w.call({ bucket: 'resources', path });
  assertEquals(status, 200, JSON.stringify(body));
  const stored = w.uploads.get(`resources/${path}`)!;
  assertEquals([stored.bytes.length, stored.contentType], [file.length, 'video/mp4']);
  const text = new TextDecoder('latin1').decode(stored.bytes);
  assert(!text.includes('\u00a9xyz') && !text.includes('loci') && !text.includes('+00.0000'));
  assert(!text.includes('Fictional Camera') && !text.includes('Imaginary One'));
  assert(text.endsWith('fictional media bytes, never read'));
  assertEquals(w.marks, [{ p_bucket: 'resources', p_name: path }]);
});

Deno.test('an iPhone .mov with HEVC is cleaned here, not refused', async () => {
  const file = mp4({ location: true, iphone: true });
  const w = world({ file });
  const path = `${PATH}.mov`;
  const { status, body } = await w.call({ bucket: 'resources', path });
  assertEquals(status, 200, JSON.stringify(body));
  const stored = w.uploads.get(`resources/${path}`)!;
  assertEquals([stored.bytes.length, stored.contentType], [file.length, 'video/quicktime']);
  const text = new TextDecoder('latin1').decode(stored.bytes);
  assert(!text.includes('+00.0000') && !text.includes('Fictional Camera'));
  assertEquals(w.marks, [{ p_bucket: 'resources', p_name: path }]);
});

Deno.test(
  'an MP4 with nothing but a gpmd track, or a non-MP4 named .mp4, stays unmarked',
  async () => {
    const gpmd = world({ file: mp4({ gpmd: true }) });
    const answer = await gpmd.call({ bucket: 'resources', path: `${PATH}.mp4` });
    assertEquals(
      [answer.status, answer.body.error.key],
      [422, 'edgeErrors.errors.videoUnverifiable'],
    );
    const text = world({ file: enc('not a video at all, only text') });
    assertEquals((await text.call({ bucket: 'resources', path: `${PATH}.mp4` })).status, 422);
    assertEquals([gpmd.marks.length, text.marks.length, gpmd.uploads.size], [0, 0, 0]);
  },
);

// ---- the sweep -------------------------------------------------------------------------------------

Deno.test('the sweep needs the cron or the scheduler key', async () => {
  const w = world();
  assertEquals((await w.call({ sweep: true }, { 'x-dm-cron-key': 'wrong' })).status, 401);
  assertEquals((await w.call({ sweep: true }, { 'x-dm-cron-key': ENV.SCHEDULER_KEY })).status, 200);
  assertEquals((await w.call({ sweep: true }, { 'x-dm-cron-key': ENV.CRON_SECRET })).status, 200);
});

Deno.test('the sweep scrubs and marks old unmarked objects and counts the failures', async () => {
  const avatar = await webp(halves(16, 16));
  const w = world({
    waiting: {
      avatars: [{ name: `${USER}/avatar/a.webp` }],
      'post-photos': [{ name: 'p1/b.jpg' }],
      resources: [{ name: `${PATH}.png` }, { name: `${PATH}-broken.png` }],
    },
    files: {
      [`avatars/${USER}/avatar/a.webp`]: avatar,
      'post-photos/p1/b.jpg': withExif(await jpeg(halves(32, 32)), 1),
      [`resources/${PATH}.png`]: await pngWithMetadata(),
      [`resources/${PATH}-broken.png`]: enc('broken'),
    },
  });
  const { status, body } = await w.call({ sweep: true }, { 'x-dm-cron-key': ENV.SCHEDULER_KEY });
  assertEquals(status, 200, JSON.stringify(body));
  assertEquals(imageScrubResponseSchema.parse(body), { swept: 3, failed: 1 });
  // A clean avatar from avatar-resize is only marked, never re-encoded.
  assert(!w.uploads.has(`avatars/${USER}/avatar/a.webp`));
  assert(clean(w.uploads.get('post-photos/p1/b.jpg')!.bytes));
  assertEquals(
    w.marks.map((mark) => `${mark.p_bucket}/${mark.p_name}`),
    [`avatars/${USER}/avatar/a.webp`, 'post-photos/p1/b.jpg', `resources/${PATH}.png`],
  );
  // The failure is logged with its bucket and reason, never the object's name.
  const log = w.lines.join('\n');
  assert(log.includes('scrub_failed') && !log.includes('broken'));
  // and recorded, so that after three failed sweeps the object waits for a system administrator
  assertEquals(w.failures, [
    {
      p_bucket: 'resources',
      p_name: `${PATH}-broken.png`,
      p_error: 'edgeErrors.errors.imageUnreadable',
    },
  ]);
});

Deno.test('a failure the database cannot record does not stop the sweep', async () => {
  const w = world({
    waiting: { resources: [{ name: `${PATH}-broken.png` }, { name: `${PATH}.png` }] },
    files: {
      [`resources/${PATH}-broken.png`]: enc('broken'),
      [`resources/${PATH}.png`]: await pngWithMetadata(),
    },
    failureRecordFails: true,
  });
  const { status, body } = await w.call({ sweep: true }, { 'x-dm-cron-key': ENV.SCHEDULER_KEY });
  assertEquals(status, 200, JSON.stringify(body));
  assertEquals(body, { swept: 1, failed: 1 });
  assert(w.lines.join('\n').includes('scrub_failure_not_recorded'));
});

Deno.test('a second sweep over the same, now marked, objects does nothing', async () => {
  const w = world({ waiting: {} });
  const { body } = await w.call({ sweep: true }, { 'x-dm-cron-key': ENV.CRON_SECRET });
  assertEquals(body, { swept: 0, failed: 0 });
  assertEquals(w.uploads.size, 0);
});

Deno.test('scrubBytes refuses an MP4 outside the library', async () => {
  try {
    await scrubBytes('post-photos', 'p/x.mp4', mp4(), scrubCodecs);
    throw new Error('not refused');
  } catch (error) {
    assertEquals((error as { status?: number }).status, 415);
  }
});
